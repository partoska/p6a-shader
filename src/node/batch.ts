/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Batch mode: `p6a-shader --script look.ts ./photos/ ./rendered/`.
//
// Each photo runs in a disposable renderer. A crash or timeout fails just
// that job. The child writes to a hidden temporary file, and the parent
// publishes it only after a successful exit. That keeps --skip-existing
// from treating a partial output as a finished photo.
//
// Nothing a batch writes may land on a photo it reads. Paths are compared by
// what they are on disk (device and inode), not as strings: a link, another
// letter case on a case-insensitive disk or a hard link can name the same
// folder or file. Outputs that already exist need --overwrite (or
// --skip-existing), so a second run never replaces photos by surprise. The
// check runs before the first photo; a file that appears at an output's name
// after it (another batch into the same folder) is kept too, since a render
// takes its name only if it is still free.

import { randomBytes } from "node:crypto";
import {
  constants,
  copyFileSync,
  type Dirent,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  extname,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import { SCRIPT_FAULTS, ScriptError } from "../core/errors";
import type { OutputFormat, ShaderJob } from "./run";
import { defaultJobs, stopRenderers, supervise } from "./supervisor";

export const PHOTO_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".avif",
  ".tif",
  ".tiff",
];

export interface BatchOptions {
  input: string;
  output: string;
  options: Omit<ShaderJob, "image">;
  // --format, or null to keep each photo's own (JPEG for AVIF and TIFF).
  format: "jpeg" | "png" | "webp" | null;
  jobs?: number;
  recursive: boolean;
  skipExisting: boolean;
  // --overwrite: replace outputs that already exist.
  overwrite: boolean;
  json: boolean;
}

interface Job {
  rel: string;
  input: string;
  output: string;
  format: OutputFormat;
}

export interface JobResult {
  input: string;
  output: string;
  ok: boolean;
  skipped?: boolean;
  ms?: number;
  width?: number;
  height?: number;
  code?: string;
  message?: string;
  line?: number | null;
  column?: number | null;
}

const formatOf = (ext: string): "jpeg" | "png" | "webp" => {
  const e = ext.toLowerCase();
  if (e === ".png") {
    return "png";
  }
  if (e === ".webp") {
    return "webp";
  }
  return "jpeg";
};

const extOf = (format: string, inputExt: string): string => {
  if (format === "jpeg") {
    return [".jpg", ".jpeg"].includes(inputExt.toLowerCase())
      ? inputExt
      : ".jpg";
  }
  return `.${format}`;
};

// A photo file, or a link to one; links to folders are not followed (they
// could loop).
const isPhoto = (dir: string, entry: Dirent): boolean => {
  if (!PHOTO_EXTENSIONS.includes(extname(entry.name).toLowerCase())) {
    return false;
  }
  if (entry.isFile()) {
    return true;
  }
  if (!entry.isSymbolicLink()) {
    return false;
  }
  return (
    statSync(join(dir, entry.name), { throwIfNoEntry: false })?.isFile() ??
    false
  );
};

// What a path is on disk, following links; null when nothing is there.
const identity = (p: string): string | null => {
  const s = statSync(p, { throwIfNoEntry: false, bigint: true });
  return s ? `${s.dev}:${s.ino}` : null;
};

// The photos under `dir` (and its subfolders with `recursive`, minus the
// output folder when it is inside), as paths relative to `dir`, sorted.
export const findPhotos = (
  dir: string,
  recursive: boolean,
  skip: string,
): string[] => {
  const skipId = identity(skip);
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = join(dir, rel);
    if (
      resolve(abs) === resolve(skip) ||
      (skipId !== null && identity(abs) === skipId)
    ) {
      return;
    }
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) {
        continue;
      }
      const r = rel ? join(rel, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if (recursive) {
          walk(r);
        }
      } else if (isPhoto(abs, entry)) {
        out.push(r);
      }
    }
  };
  walk("");
  return out.sort((a, b) => a.localeCompare(b));
};

const planJobs = (opts: BatchOptions): Job[] => {
  const outAbs = resolve(opts.output);
  const jobs = findPhotos(opts.input, opts.recursive, outAbs).map((rel) => {
    const ext = extname(rel);
    const format = opts.format ?? formatOf(ext);
    const name = basename(rel, ext) + extOf(format, ext);
    return {
      rel,
      input: join(opts.input, rel),
      output: join(opts.output, dirname(rel), name),
      format,
    };
  });
  return jobs;
};

// Whether file names in `dir` ignore letter case (the default on macOS and
// Windows), so that DSC001.jpg and dsc001.jpg are one file there.
const ignoresCase = (dir: string): boolean => {
  const name = `.p6a-shader-case-${process.pid}`;
  const probe = join(dir, `${name}-Ab`);
  writeFileSync(probe, "");
  try {
    return existsSync(join(dir, `${name}-aB`));
  } finally {
    rmSync(probe, { force: true });
  }
};

// Refuses a plan that would write over a photo it reads, write two photos to
// one file, or replace outputs that exist without --overwrite. Runs once the
// output folder exists, before any photo is rendered.
const guard = (opts: BatchOptions, jobs: Job[]): void => {
  // a.jpg and a.png would both become a.jpg with --format jpeg; on a disk
  // that ignores case, so would DSC001.jpg and dsc001.png.
  const folded = ignoresCase(opts.output);
  // The deepest folder of the path that exists, as it is on disk, and the
  // rest of the path: output subfolders that link to one folder collide.
  const key = (p: string) => {
    let dir = dirname(resolve(p));
    let rest = basename(p);
    let id = identity(dir);
    while (id === null && dirname(dir) !== dir) {
      rest = join(basename(dir), rest);
      dir = dirname(dir);
      id = identity(dir);
    }
    const n = rest.normalize("NFC");
    return `${id ?? dir}/${folded ? n.toLowerCase() : n}`;
  };
  const seen = new Map<string, Job>();
  for (const j of jobs) {
    const other = seen.get(key(j.output));
    if (other) {
      throw new Error(
        `${other.rel} and ${j.rel} would both be written to ${j.output}` +
          (other.output.toLowerCase() === j.output.toLowerCase() &&
          other.output !== j.output
            ? " (this disk ignores the letter case of file names)"
            : other.output !== j.output
              ? " (their folders are one folder on disk)"
              : ""),
      );
    }
    seen.set(key(j.output), j);
  }

  const inputs = new Map<string, string>();
  for (const j of jobs) {
    const id = identity(j.input);
    if (id) {
      inputs.set(id, j.input);
    }
  }
  const existing: Job[] = [];
  for (const j of jobs) {
    const id = identity(j.output);
    if (id === null) {
      continue;
    }
    const photo = inputs.get(id);
    if (photo) {
      throw new Error(
        `${j.output} is the input photo ${photo}; choose an <output> folder outside the photos`,
      );
    }
    existing.push(j);
  }
  if (existing.length && !opts.overwrite && !opts.skipExisting) {
    const n = existing.length;
    throw new Error(
      `${n} output${n === 1 ? "" : "s"} already exist${n === 1 ? "s" : ""} (${existing[0].output}${n > 1 ? ", ..." : ""}); ` +
        "pass --overwrite to replace them or --skip-existing to keep them",
    );
  }
};

// A hidden name next to the output, unique to this render: never a file
// that was there before, nor another render's.
const temporaryFor = (output: string): string =>
  join(
    dirname(output),
    `.${basename(output)}.${randomBytes(6).toString("hex")}.partial`,
  );

// Puts a finished render at its name. With --overwrite it replaces what is
// there; otherwise it takes the name only while it is free, atomically (a
// hard link, or an exclusive copy where the disk has no hard links), and
// returns false when another file took it first.
const putInPlace = (temp: string, output: string, overwrite: boolean) => {
  if (overwrite) {
    renameSync(temp, output);
    return true;
  }
  try {
    try {
      linkSync(temp, output);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (
        code === "EEXIST" ||
        !["EPERM", "ENOTSUP", "ENOSYS"].includes(code ?? "")
      ) {
        throw e;
      }
      copyFileSync(temp, output, constants.COPYFILE_EXCL);
    }
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") {
      return false;
    }
    throw e;
  } finally {
    rmSync(temp, { force: true });
  }
};

const renderOne = async (
  opts: BatchOptions,
  job: Job,
  stopped: () => boolean,
): Promise<JobResult> => {
  const t0 = performance.now();
  const partial = temporaryFor(job.output);
  const base = () => ({
    input: job.input,
    output: job.output,
    ms: Math.round(performance.now() - t0),
  });
  const { seed, output } = opts.options;
  const key = seed === undefined ? job.rel : `${seed}:${job.rel}`;
  try {
    const { width, height } = await supervise({
      kind: "file",
      input: job.input,
      partial,
      job: {
        ...opts.options,
        seed: key.split(sep).join("/"),
        output: { ...output, format: job.format },
      },
    });
    if (!putInPlace(partial, job.output, opts.overwrite)) {
      return opts.skipExisting
        ? { ...base(), ok: true, skipped: true }
        : {
            ...base(),
            ok: false,
            code: "EXISTS",
            message: `${job.output} appeared while rendering and was kept; pass --overwrite to replace it`,
          };
    }
    return { ...base(), ok: true, width, height };
  } catch (e) {
    rmSync(partial, { force: true });
    if (stopped()) {
      return { ...base(), ok: false, code: "STOPPED", message: "interrupted" };
    }
    const error =
      e instanceof ScriptError
        ? e
        : new ScriptError("ERROR", (e as Error).message);
    return {
      ...base(),
      ok: false,
      code: error.code,
      message: error.message,
      line: error.line ?? null,
      column: error.column ?? null,
    };
  }
};

const describe = (r: JobResult): string => {
  if (r.skipped) {
    return "skipped (exists)";
  }
  if (r.ok) {
    return `ok  ${r.ms} ms`;
  }
  const at = r.line ? ` (line ${r.line}${r.column ? `:${r.column}` : ""})` : "";
  return `${r.code}  ${r.message}${at}`;
};

// Runs the batch; resolves to the process exit code: 0 when every photo
// rendered (or was skipped), 2 when any failed because of the script, 1 when
// any failed for another reason.
export const runBatch = async (opts: BatchOptions): Promise<number> => {
  const jobs = planJobs(opts);
  if (jobs.length === 0) {
    throw new Error(
      `no photos in ${opts.input} (${PHOTO_EXTENSIONS.join(" ")})`,
    );
  }
  mkdirSync(opts.output, { recursive: true });
  guard(opts, jobs);
  const width = String(jobs.length).length;
  const results: JobResult[] = [];
  const t0 = performance.now();
  let next = 0;
  let finished = 0;
  let stopping = false;

  const report = (r: JobResult, rel: string) => {
    finished++;
    results.push(r);
    const n = String(finished).padStart(width);
    process.stderr.write(`[${n}/${jobs.length}] ${rel}  ${describe(r)}\n`);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(r)}\n`);
    }
  };

  const onSignal = () => {
    stopping = true;
    stopRenderers();
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  const worker = async () => {
    while (!stopping && next < jobs.length) {
      const job = jobs[next++];
      if (opts.skipExisting && existsSync(job.output)) {
        report(
          { input: job.input, output: job.output, ok: true, skipped: true },
          job.rel,
        );
        continue;
      }
      mkdirSync(dirname(job.output), { recursive: true });
      report(await renderOne(opts, job, () => stopping), job.rel);
    }
  };
  const jobsN = Math.max(1, Math.min(opts.jobs ?? defaultJobs(), jobs.length));
  try {
    await Promise.all(Array.from({ length: jobsN }, worker));
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  const failed = results.filter((r) => !r.ok);
  const skipped = results.filter((r) => r.skipped).length;
  const rendered = results.length - failed.length - skipped;
  const byCode = new Map<string, number>();
  for (const r of failed) {
    byCode.set(r.code ?? "ERROR", (byCode.get(r.code ?? "ERROR") ?? 0) + 1);
  }
  const codes = [...byCode].map(([c, n]) => `${n} ${c}`).join(", ");
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  process.stderr.write(
    `${stopping ? "Stopped. " : ""}Rendered ${rendered} of ${jobs.length} in ${secs} s` +
      `${skipped ? `, ${skipped} skipped` : ""}` +
      `${failed.length ? `, ${failed.length} failed (${codes})` : ""}` +
      ` [${jobsN} at a time]\n`,
  );
  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify({ summary: { total: jobs.length, rendered, skipped, failed: failed.length, seconds: Number(secs) } })}\n`,
    );
  }
  if (stopping) {
    return 130;
  }
  if (failed.some((r) => SCRIPT_FAULTS.includes(r.code as never))) {
    return 2;
  }
  return failed.length ? 1 : 0;
};

export const isDirectory = (p: string): boolean =>
  p !== "-" && (statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false);

// Where an output folder must not be: the input folder itself, under any
// name (a link to it, or another letter case on a disk that ignores case).
export const sameDir = (a: string, b: string): boolean => {
  if (relative(resolve(a), resolve(b)) === "") {
    return true;
  }
  const id = identity(a);
  return id !== null && id === identity(b);
};

// Whether two paths name one file on disk (see sameDir).
export const sameFile = (a: string, b: string): boolean => {
  const id = identity(a);
  return id !== null && id === identity(b);
};
