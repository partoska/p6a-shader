/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// p6a-shader: runs a script on a photo, like `magick` runs a conversion.
//
// Exit codes:
//   0  done
//   1  usage error, unreadable input or another failure that is not the
//      script's; a JSON line {code, message} on stderr (except for usage)
//   2  the script failed: INVALID_SCRIPT, SCRIPT_ERROR, TIMEOUT, MEMORY or
//      REJECTED; a JSON line {code, message, line, column, logs} on stderr

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { parseArgs } from "node:util";

import { SUPPORTED_APIS } from "../api";
import { check } from "../core/check";
import { SCRIPT_FAULTS, ScriptError } from "../core/errors";
import type { Limits } from "../core/limits";
import { isDirectory, runBatch, sameDir, sameFile } from "./batch";
import { findPreset, PRESETS, type Preset } from "./presets";
import type { OutputFormat, ShaderJob } from "./run";
import {
  hasNoSnapshot,
  runShader,
  runShaderDirect,
  stopRenderers,
  supervise,
} from "./supervisor";
import { formatReport, runCheck } from "./trial";

declare const __VERSION__: string;

const BANNER = String.raw`
   ______           __
  / __/ /  ___ ____/ /__ ____
 _\ \/ _ \/ _ ${"`"}/ _  / -_) __/
/___/_//_/\_,_/\_,_/\__/_/

Partoska Shader (p6a-shader) v${__VERSION__}, <https://github.com/partoska/p6a-shader>
Copyright (C) 2026 Fabrika Charvat s.r.o.
Licensed under the MIT License.

`;

const USAGE = `Usage: p6a-shader (--script <file> | --preset <name>) [options] <input> <output>
       p6a-shader --check (--script <file> | --preset <name>) [--json] [--direct]
       p6a-shader --list-presets
       p6a-shader --init <preset> > look.ts

Runs an image script (a "shader", TypeScript or JavaScript) on a photo in a
sandbox. Each render runs in a fresh child process by default.
Use - for stdin (script or input) or stdout (output). With a folder as
<input>, render every photo in it (JPEG, PNG, WebP, AVIF, TIFF) into the
<output> folder. The script names its API version in its import:
  import { defineShader } from "@partoska/p6a-shader/v1";
Supported versions: ${SUPPORTED_APIS.map((v) => `v${v}`).join(", ")}.

Options:
  --script <file>         The script to run.
  --preset <name>         Run a built-in script instead, e.g. film-strip.
  --list-presets          List the built-in scripts.
  --init <preset>         Print a built-in script, to start your own from.
  --check                 Check the script without a photo: its shape, then
                          trial renders on three generated photos (EXIF and
                          none, portrait, a small panorama). Writes nothing.
  --direct                Render in this process, keeping the script sandbox.
                          Skips child supervision for one photo or --check.
                          Use only for trusted jobs or with your own supervisor.
  --font <family=file>    Register a TTF/OTF font for ctx.font. Repeatable;
                          repeat a family to add its weights and styles.
  --sticker <name=file>   Make an image available as sticker(name). Repeatable.
  --extra-meta <json>     Fields for the script's meta.extra, a JSON object.
  --location              Expose GPS to the script and keep it in the EXIF.
  --seed <text>           Seed for Math.random (e.g. the photo's id).
  --max-dim <px>          Downscale the photo to this longest side first.
  --format <fmt>          jpeg, png or webp (default: from the output name).
  --quality <1-100>       JPEG/WebP quality (default 90).
  --no-exif               Do not copy the photo's EXIF into a JPEG output.
  --timeout <ms>          Script time in ms (default 15000), checked between
                          drawing calls. The supervisor kills a stuck render
                          after this plus 15000 ms for startup and image I/O.
  --memory <MB>           The script's heap limit (default 512; approximate,
                          and the photo and canvases are outside it).
  --json                  Print {api, width, height, mime, logs, stats} (and
                          meta with --print-meta); errors, usage ones too,
                          are one JSON line on stderr.
  --print-meta            Print the meta object the script saw to stdout.
  -h, --help              Show this help.
  -V, --version           Show the version.

Folders (a folder as <input>):
  --jobs <n>              Photos at a time (default: one per core, at most one
                          per 2.5 GB of memory or of a container's limit).
  --recursive             Include subfolders, mirrored in <output>.
  --skip-existing         Leave photos whose output already exists.
  --overwrite             Replace outputs that already exist (without it, or
                          --skip-existing, a batch that finds any stops).
  --seed defaults to each photo's path (--seed X makes it X:<path>), and
  --json prints one JSON line per photo, then a summary. Exit code: 0 all
  rendered, 2 a photo failed because of the script, 1 for another reason.
`;

const fail = (code: string, message: string): never => {
  process.stderr.write(`${JSON.stringify({ code, message })}\n`);
  process.exit(1);
};

// With --json a usage error is one JSON line, like every other error, so a
// program reading stderr never has to parse the help text.
const wantsJson = process.argv.slice(2).includes("--json");

const usage = (message: string): never => {
  process.stderr.write(
    wantsJson
      ? `${JSON.stringify({ code: "USAGE", message })}\n`
      : `p6a-shader: ${message}\n\n${USAGE}`,
  );
  process.exit(1);
};

const readStdin = (): Buffer => readFileSync(0);

const preset = (name: string): Preset =>
  findPreset(name) ??
  usage(
    `unknown preset "${name}"; presets: ${PRESETS.map((p) => p.name).join(", ")}`,
  );

// "name=path" pairs from a repeatable option.
const pairs = (
  values: string[] | undefined,
  what: string,
): [string, string][] =>
  (values ?? []).map((v) => {
    const i = v.indexOf("=");
    if (i < 1 || i === v.length - 1) {
      usage(`--${what} expects name=file, got "${v}"`);
    }
    return [v.slice(0, i), v.slice(i + 1)];
  });

const int = (v: string | undefined, what: string): number | undefined => {
  if (v === undefined) {
    return undefined;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) {
    usage(`--${what} expects a positive whole number, got "${v}"`);
  }
  return n;
};

type Values = Record<string, string | string[] | boolean | undefined>;

type Options = Omit<ShaderJob, "image">;

const readOptions = (
  v: Values,
  chosen: Preset | null,
  extra: Record<string, unknown> | null,
  limits: Partial<Limits>,
): Options => {
  try {
    const fonts: Record<string, string[]> = Object.create(null);
    const stickers: Record<string, Buffer> = Object.create(null);
    for (const [family, file] of pairs(
      v.font as string[] | undefined,
      "font",
    )) {
      fonts[family] ??= [];
      fonts[family].push(file);
    }
    for (const [name, file] of pairs(
      v.sticker as string[] | undefined,
      "sticker",
    )) {
      stickers[name] = readFileSync(file);
    }
    return {
      code: chosen
        ? chosen.code
        : (v.script === "-"
            ? readStdin()
            : readFileSync(v.script as string)
          ).toString("utf8"),
      seed: v.seed as string | undefined,
      fonts,
      stickers,
      metadata: { includeLocation: v.location === true, extra },
      limits,
    };
  } catch (e) {
    return fail("BAD_INPUT", (e as Error).message);
  }
};

// <input> is a folder: render every photo in it into the <output> folder,
// each in its own process (batch.ts). The script, fonts and stickers are
// checked once here, so a broken one fails once, not once per photo.
const batch = async (
  v: Values,
  input: string,
  output: string,
  readJob: () => Options,
): Promise<void> => {
  if (output === "-") {
    usage("with a folder as <input>, <output> must be a folder too");
  }
  if (v["print-meta"]) {
    usage("--print-meta is for one photo, not a folder");
  }
  if (sameDir(input, output)) {
    usage("<output> must not be the <input> folder");
  }
  if (v.overwrite && v["skip-existing"]) {
    usage("use --overwrite or --skip-existing, not both");
  }
  if (existsSync(output) && !isDirectory(output)) {
    usage(
      `${output} is a file; with a folder as <input>, <output> must be a folder`,
    );
  }
  const jobs = int(v.jobs as string | undefined, "jobs");

  const options = readJob();
  const checked = check(options.code);
  if (!checked.ok) {
    const { code: c, message, line, column } = checked;
    process.stderr.write(
      `${JSON.stringify({ code: c, message, line, column, logs: [] })}\n`,
    );
    process.exitCode = 2;
    return;
  }
  if (
    Object.keys(options.fonts ?? {}).length ||
    Object.keys(options.stickers ?? {}).length
  ) {
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    try {
      await supervise({ kind: "assets", job: options });
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
    }
  }
  try {
    process.exitCode = await runBatch({
      input,
      output,
      options,
      format: options.output?.format ?? null,
      jobs,
      recursive: v.recursive === true,
      skipExisting: v["skip-existing"] === true,
      overwrite: v.overwrite === true,
      json: v.json === true,
    });
  } catch (e) {
    fail("BAD_INPUT", (e as Error).message);
  }
};

// --check: the script's shape, then trial renders on generated photos
// (trial.ts). Exit code 0 when all pass, 2 when the script fails.
const checkScript = async (
  v: Values,
  chosen: Preset | null,
  readJob: () => Options,
): Promise<void> => {
  for (const flag of ["format", "quality", "no-exif", "print-meta"]) {
    if (v[flag] !== undefined) {
      usage(`--${flag} is for a render, not --check`);
    }
  }
  const report = await runCheck(
    { ...readJob(), output: { format: "jpeg" } },
    v.direct === true,
  );
  const name = chosen
    ? chosen.name
    : v.script === "-"
      ? "<stdin>"
      : (v.script as string);
  process.stdout.write(
    v.json ? `${JSON.stringify(report)}\n` : formatReport(name, report),
  );
  process.exitCode = report.ok ? 0 : 2;
  setTimeout(() => process.exit(), 10_000).unref();
};

const main = async (): Promise<void> => {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        script: { type: "string" },
        preset: { type: "string" },
        "list-presets": { type: "boolean" },
        init: { type: "string" },
        font: { type: "string", multiple: true },
        sticker: { type: "string", multiple: true },
        "extra-meta": { type: "string" },
        location: { type: "boolean" },
        seed: { type: "string" },
        "max-dim": { type: "string" },
        format: { type: "string" },
        quality: { type: "string" },
        "no-exif": { type: "boolean" },
        timeout: { type: "string" },
        memory: { type: "string" },
        json: { type: "boolean" },
        "print-meta": { type: "boolean" },
        check: { type: "boolean" },
        direct: { type: "boolean" },
        jobs: { type: "string" },
        recursive: { type: "boolean" },
        "skip-existing": { type: "boolean" },
        overwrite: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "V" },
      },
    });
  } catch (e) {
    return usage((e as Error).message);
  }
  const { values: v, positionals } = parsed as {
    values: Values;
    positionals: string[];
  };

  if (v.help) {
    process.stdout.write(BANNER + USAGE);
    return;
  }
  if (v.version) {
    process.stdout.write(`p6a-shader ${__VERSION__}\n`);
    return;
  }
  if (v["list-presets"]) {
    const width = Math.max(...PRESETS.map((p) => p.name.length));
    for (const p of PRESETS) {
      process.stdout.write(`${p.name.padEnd(width)}  ${p.description}\n`);
    }
    return;
  }
  if (v.init !== undefined) {
    if (positionals.length) {
      usage("--init prints a script to stdout and takes no files");
    }
    process.stdout.write(preset(v.init as string).code);
    return;
  }
  if (v.check && positionals.length) {
    usage("--check needs no photo: it renders its own test photos");
  }
  if (!v.check && positionals.length !== 2) {
    usage("expected <input> and <output>");
  }
  const [input, output] = positionals;
  const scriptPath = v.script as string | undefined;
  if (scriptPath !== undefined && v.preset !== undefined) {
    usage("use --script or --preset, not both");
  }
  if (!scriptPath && v.preset === undefined) {
    usage("--script or --preset is required");
  }
  const chosen = v.preset === undefined ? null : preset(v.preset as string);
  if (scriptPath === "-" && input === "-") {
    usage("only one of --script and <input> can be stdin");
  }
  if ((v.json || v["print-meta"]) && output === "-") {
    usage("--json and --print-meta need an output file, not stdout");
  }

  let extra: Record<string, unknown> | null = null;
  if (v["extra-meta"] !== undefined) {
    try {
      extra = JSON.parse(v["extra-meta"] as string);
    } catch {
      usage("--extra-meta expects JSON");
    }
    if (!extra || typeof extra !== "object" || Array.isArray(extra)) {
      usage("--extra-meta expects a JSON object");
    }
  }

  const quality = int(v.quality as string | undefined, "quality");
  const limits: Partial<Limits> = {};
  const maxDim = int(v["max-dim"] as string | undefined, "max-dim");
  const timeout = int(v.timeout as string | undefined, "timeout");
  const memory = int(v.memory as string | undefined, "memory");
  if (maxDim) {
    limits.maxDim = maxDim;
  }
  if (timeout) {
    limits.timeoutMs = timeout;
    limits.hostBudgetMs = timeout;
  }
  if (memory) {
    limits.memoryMB = memory;
  }
  if (
    v.format !== undefined &&
    !["jpeg", "png", "webp"].includes(v.format as string)
  ) {
    usage("--format expects jpeg, png or webp");
  }

  const folder = !v.check && isDirectory(input);
  if (folder && v.direct) {
    usage(
      "--direct is for one photo or --check. Folder renders always use a child process per photo.",
    );
  }
  if (v.direct && !hasNoSnapshot()) {
    return restartForDirect();
  }
  if (!folder && !v.direct) {
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
  }
  // Validate usage before opening any files or waiting on stdin.
  const readJob = (): Options => ({
    ...readOptions(v, chosen, extra, limits),
    output: {
      format: v.format as OutputFormat | undefined,
      quality,
      exif: v["no-exif"] !== true,
    },
  });
  if (v.check) {
    return checkScript(v, chosen, readJob);
  }
  if (folder) {
    return batch(v, input, output, readJob);
  }
  if (
    v.jobs !== undefined ||
    v.recursive ||
    v["skip-existing"] ||
    v.overwrite
  ) {
    usage(
      "--jobs, --recursive, --skip-existing and --overwrite need a folder as <input>",
    );
  }
  if (input !== "-" && output !== "-" && sameFile(input, output)) {
    usage("<output> is the <input> photo; write to another file");
  }

  const formatName =
    (v.format as string | undefined) ??
    extname(output).slice(1).toLowerCase().replace("jpg", "jpeg");
  if (!["jpeg", "png", "webp"].includes(formatName)) {
    usage("cannot tell the output format: use --format jpeg|png|webp");
  }

  const options = readJob();
  let image: Buffer;
  try {
    image = input === "-" ? readStdin() : readFileSync(input);
  } catch (e) {
    return fail("BAD_INPUT", (e as Error).message);
  }

  const render = v.direct ? runShaderDirect : runShader;
  const result = await render({
    ...options,
    image,
    output: { ...options.output, format: formatName as OutputFormat },
  });
  if (output === "-") {
    process.stdout.write(result.image);
  } else {
    writeFileSync(output, result.image);
  }
  // One JSON document on stdout: with --json, --print-meta adds meta to it.
  if (v.json) {
    process.stdout.write(
      `${JSON.stringify({
        api: result.api,
        width: result.width,
        height: result.height,
        mime: result.mime,
        logs: result.logs,
        stats: result.stats,
        ...(v["print-meta"] ? { meta: result.meta } : {}),
      })}\n`,
    );
  } else if (v["print-meta"]) {
    process.stdout.write(`${JSON.stringify(result.meta, null, 2)}\n`);
  }
};

// --direct runs isolated-vm here, which needs node --no-node-snapshot. The
// shebang passes it, but not `node cli.js` or a launcher that drops it. Then
// this process becomes the CLI again, with the flag (execve: the same PID,
// stdin and stdout, so whatever supervises it still can). Never a second
// process: one left behind when its launcher is killed would keep running.
// Where execve is missing (Windows), ask for the flag instead.
const restartForDirect = (): never => {
  const args = [
    process.execPath,
    "--no-node-snapshot",
    ...process.execArgv,
    process.argv[1],
    ...process.argv.slice(2),
  ];
  try {
    process.execve?.(process.execPath, args);
  } catch {
    // Not on this platform.
  }
  return usage(
    "--direct needs Node started with --no-node-snapshot: node --no-node-snapshot cli.js --direct ...",
  );
};

// Batch mode handles interruption itself so it can also remove partial files.
const interrupt = () => {
  stopRenderers();
  process.exit(130);
};

main().catch((e) => {
  if (e instanceof ScriptError) {
    process.stderr.write(`${JSON.stringify(e)}\n`);
    // Let Node end on its own. Exiting at once crashes the process (SIGSEGV)
    // while isolated-vm still tears down an isolate that hit its memory
    // limit; the timer only ends a run that something keeps alive.
    process.exitCode = SCRIPT_FAULTS.includes(e.code) ? 2 : 1;
    setTimeout(() => process.exit(), 10_000).unref();
    return;
  }
  fail("ERROR", String((e as Error)?.message ?? e));
});
