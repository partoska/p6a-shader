/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The CLI with a folder as <input>: every photo rendered into the output
// folder, each in its own process; failures reported per photo.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as fx from "./fixtures.mts";

const CLI = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "dist",
  "cli.js",
);

let root: string;
let photos: string;

const cli = (args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(CLI, args, {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

const out = (name: string) => join(root, name);

// The CLI, not waited for: resolves when it exits.
const cliAsync = (args: string[]) => {
  const child = spawn(CLI, args, { env: process.env });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => {
    stdout += d;
  });
  child.stderr.on("data", (d) => {
    stderr += d;
  });
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (done) => child.on("close", (status) => done({ status, stdout, stderr })),
  );
};

// A script that takes about `ms` to render, so tests can act meanwhile.
const slow = (name: string, ms: number) =>
  script(
    name,
    `edit(ctx, { image }) { const t = Date.now(); while (Date.now() - t < ${ms}) {} ctx.drawImage(image, 0, 0); }`,
  );

const script = (name: string, body: string) => {
  const path = join(root, name);
  writeFileSync(
    path,
    `${fx.IMPORT}\nexport default defineShader({ ${body} });\n`,
  );
  return path;
};

// Every file under a folder, relative, sorted.
const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath.slice(dir.length + 1), e.name))
    .sort();

const pixel = async (file: string) => {
  const { data } = await sharp(file)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [...data.subarray(0, 3)];
};

before(async () => {
  root = mkdtempSync(join(tmpdir(), "p6a-shader-batch-"));
  photos = join(root, "photos");
  mkdirSync(join(photos, "sub"), { recursive: true });
  const jpeg = await fx.exifJpeg();
  writeFileSync(join(photos, "a.jpg"), jpeg);
  writeFileSync(join(photos, "copy.jpg"), jpeg);
  writeFileSync(join(photos, "sub", "c.jpeg"), jpeg);
  await sharp(jpeg).png().toFile(join(photos, "b.png"));
  await sharp(jpeg).avif().toFile(join(photos, "d.avif"));
  writeFileSync(join(photos, "notes.txt"), "not a photo");
  writeFileSync(join(photos, ".hidden.jpg"), jpeg);
  // A linked folder is not followed (it could loop); a dangling link is skipped.
  symlinkSync(photos, join(photos, "sub", "loop"));
  symlinkSync(join(root, "missing.jpg"), join(photos, "dangling.jpg"));
});

describe("p6a-shader with a folder", () => {
  test("--direct cannot disable supervision for a folder", () => {
    const r = cli([
      "--preset",
      "vignette",
      "--direct",
      "--json",
      photos,
      out("direct"),
    ]);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stderr).code, "USAGE");
    assert.match(r.stderr, /--direct/);
    assert.equal(existsSync(out("direct")), false);
  });

  test("renders every photo, keeping names and formats (AVIF to JPEG)", async () => {
    const r = cli(["--preset", "vignette", photos, out("plain")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(files(out("plain")), [
      "a.jpg",
      "b.png",
      "copy.jpg",
      "d.jpg",
    ]);
    assert.equal(
      (await sharp(join(out("plain"), "b.png")).metadata()).format,
      "png",
    );
    assert.equal(
      (await sharp(join(out("plain"), "d.jpg")).metadata()).format,
      "jpeg",
    );
    assert.match(r.stderr, /\[\d\/4\] a\.jpg {2}ok {2}\d+ ms/);
    assert.match(r.stderr, /Rendered 4 of 4 in [\d.]+ s \[\d+ at a time\]/);
  });

  test("--recursive mirrors subfolders; --format names the outputs", () => {
    const r = cli([
      "--preset",
      "vignette",
      "--recursive",
      "--format",
      "webp",
      photos,
      out("rec"),
    ]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(files(out("rec")), [
      "a.webp",
      "b.webp",
      "copy.webp",
      "d.webp",
      "sub/c.webp",
    ]);
  });

  test("a bad photo fails alone, with exit 1 and no file left", () => {
    const dir = join(root, "mixed");
    mkdirSync(dir);
    writeFileSync(join(dir, "good.jpg"), readFileSync(join(photos, "a.jpg")));
    writeFileSync(join(dir, "bad.jpg"), "not a photo");
    const r = cli(["--preset", "vignette", "--json", dir, out("mixed-out")]);
    assert.equal(r.status, 1);
    assert.deepEqual(files(out("mixed-out")), ["good.jpg"]);
    const lines = r.stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const bad = lines.find((l) => l.input?.endsWith("bad.jpg"));
    assert.equal(bad.ok, false);
    assert.equal(bad.code, "BAD_INPUT");
    assert.equal(lines.find((l) => l.input?.endsWith("good.jpg")).ok, true);
    const { summary } = lines.at(-1);
    assert.deepEqual(
      [summary.total, summary.rendered, summary.skipped, summary.failed],
      [2, 1, 0, 1],
    );
    assert.match(r.stderr, /bad\.jpg {2}BAD_INPUT/);
  });

  test("--skip-existing leaves outputs that exist", () => {
    const dir = out("skip");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jpg"), "keep me");
    const r = cli(["--preset", "vignette", "--skip-existing", photos, dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(dir, "a.jpg"), "utf8"), "keep me");
    assert.match(r.stderr, /a\.jpg {2}skipped \(exists\)/);
    assert.ok(existsSync(join(dir, "b.png")));
  });

  test("each photo gets its own seed, the same on every run", async () => {
    const noise = script(
      "noise.ts",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: script source.
      "edit(ctx, { image }) { ctx.fillStyle = `rgb(${Math.floor(Math.random() * 256)}, ${Math.floor(Math.random() * 256)}, 0)`; ctx.fillRect(0, 0, image.width, image.height); }",
    );
    cli(["--script", noise, "--format", "png", photos, out("seed1")]);
    cli(["--script", noise, "--format", "png", photos, out("seed2")]);
    const a = await pixel(join(out("seed1"), "a.png"));
    assert.notDeepEqual(a, await pixel(join(out("seed1"), "copy.png")));
    assert.deepEqual(a, await pixel(join(out("seed2"), "a.png")));
    // --seed X makes it X:<path>: different again, and stable.
    cli([
      "--script",
      noise,
      "--format",
      "png",
      "--seed",
      "x",
      photos,
      out("seed3"),
    ]);
    assert.notDeepEqual(a, await pixel(join(out("seed3"), "a.png")));
  });

  test("a script error fails every photo with exit 2", () => {
    const bad = script("throws.ts", "edit() { throw new Error('nope'); }");
    const r = cli(["--script", bad, photos, out("throws")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /a\.jpg {2}SCRIPT_ERROR {2}nope \(line 2:/);
    assert.deepEqual(files(out("throws")), []);
  });

  test("an invalid script fails once, before any photo", () => {
    const bad = join(root, "invalid.ts");
    writeFileSync(bad, "export default 1;\n");
    const r = cli(["--script", bad, photos, out("invalid")]);
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stderr.trim()).code, "INVALID_SCRIPT");
    assert.equal(existsSync(out("invalid")), false);
  });

  test("a missing font fails once, before any photo", () => {
    const r = cli([
      "--preset",
      "vignette",
      "--font",
      "X=nope.ttf",
      photos,
      out("font"),
    ]);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stderr.trim()).code, "BAD_INPUT");
    assert.equal(existsSync(out("font")), false);
  });

  test("a render past the time limit is killed", () => {
    const loop = script("loop.ts", "edit() { for (;;) {} }");
    // A negative grace kills the child before its own limit would stop it.
    const r = cli(
      ["--script", loop, "--timeout", "8000", photos, out("killed")],
      {
        P6A_SHADER_KILL_GRACE_MS: "-7000",
      },
    );
    assert.equal(r.status, 2);
    assert.match(
      r.stderr,
      /a\.jpg {2}TIMEOUT {2}killed after \d+ ms \(time limit 8000 ms\)/,
    );
    assert.deepEqual(files(out("killed")), []);
  });

  test("--jobs 1 renders one at a time, in order", () => {
    const r = cli([
      "--preset",
      "vignette",
      "--jobs",
      "1",
      photos,
      out("serial"),
    ]);
    assert.equal(r.status, 0, r.stderr);
    const names = [...r.stderr.matchAll(/\] (\S+) {2}ok/g)].map((m) => m[1]);
    assert.deepEqual(names, ["a.jpg", "b.png", "copy.jpg", "d.avif"]);
    assert.match(r.stderr, /\[1 at a time\]/);
  });

  test("an output folder inside the input is not rendered again", () => {
    const dir = join(root, "nested");
    mkdirSync(join(dir, "out"), { recursive: true });
    writeFileSync(join(dir, "a.jpg"), readFileSync(join(photos, "a.jpg")));
    // An earlier run's output, which a recursive scan must not pick up.
    writeFileSync(
      join(dir, "out", "a.jpg"),
      readFileSync(join(photos, "a.jpg")),
    );
    const r = cli([
      "--preset",
      "vignette",
      "--recursive",
      "--overwrite",
      dir,
      join(dir, "out"),
    ]);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /out\//);
    assert.match(r.stderr, /Rendered 1 of 1/);
  });

  test("a link to a photo is rendered", () => {
    const dir = join(root, "links");
    mkdirSync(dir);
    symlinkSync(join(photos, "a.jpg"), join(dir, "linked.jpg"));
    const r = cli(["--preset", "vignette", dir, out("links-out")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(files(out("links-out")), ["linked.jpg"]);
  });

  test("two photos that would share an output name stop the batch", () => {
    const dir = join(root, "clash");
    mkdirSync(dir);
    writeFileSync(join(dir, "x.jpg"), readFileSync(join(photos, "a.jpg")));
    writeFileSync(join(dir, "x.png"), readFileSync(join(photos, "b.png")));
    const r = cli([
      "--preset",
      "vignette",
      "--format",
      "jpeg",
      dir,
      out("clash-out"),
    ]);
    assert.equal(r.status, 1);
    assert.match(
      JSON.parse(r.stderr.trim()).message,
      /x\.jpg and x\.png would both be written/,
    );
  });

  // Whether this disk ignores the letter case of file names (macOS and
  // Windows by default); Linux CI usually does not.
  const ignoresCase = () => existsSync(join(root, "PHOTOS"));

  // A folder of photos that must come out of every refused run unchanged.
  const originals = (name: string) => {
    const dir = join(root, name);
    mkdirSync(dir);
    const bytes = readFileSync(join(photos, "a.jpg"));
    writeFileSync(join(dir, "DSC001.jpg"), bytes);
    return {
      dir,
      intact: () =>
        assert.deepEqual(readFileSync(join(dir, "DSC001.jpg")), bytes),
    };
  };

  test("an output folder that links to the input is refused", () => {
    const { dir, intact } = originals("linked-in");
    const link = join(root, "linked-out");
    symlinkSync(dir, link);
    const r = cli(["--preset", "vignette", dir, link]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /must not be the <input> folder/);
    intact();
  });

  test("the input folder in another letter case is refused where case is ignored", (t) => {
    const { dir, intact } = originals("Cased");
    const other = join(root, "cased");
    const r = cli(["--preset", "vignette", dir, other]);
    if (!ignoresCase()) {
      t.diagnostic("this disk tells letter case apart: two folders");
      assert.equal(r.status, 0, r.stderr);
      intact();
      return;
    }
    assert.equal(r.status, 1);
    assert.match(r.stderr, /must not be the <input> folder/);
    intact();
  });

  test("names that differ only in letter case stop the batch where case is ignored", (t) => {
    const { dir } = originals("case-clash");
    writeFileSync(join(dir, "dsc001.png"), readFileSync(join(photos, "b.png")));
    const target = out("case-clash-out");
    const args = ["--preset", "vignette", "--format", "jpeg", dir, target];
    if (!existsSync(join(dir, "DSC001.png"))) {
      t.diagnostic("this disk tells letter case apart: two outputs");
      assert.equal(cli(args).status, 0);
      assert.deepEqual(files(target), ["DSC001.jpg", "dsc001.jpg"]);
      return;
    }
    const r = cli(args);
    assert.equal(r.status, 1);
    assert.match(
      JSON.parse(r.stderr.trim()).message,
      /DSC001\.jpg and dsc001\.png would both be written .*ignores the letter case/,
    );
    assert.deepEqual(files(target), []);
  });

  test("an output that is an input photo (a hard link) is refused", () => {
    const { dir, intact } = originals("hard-in");
    const target = out("hard-out");
    mkdirSync(target);
    linkSync(join(dir, "DSC001.jpg"), join(target, "DSC001.jpg"));
    const r = cli(["--preset", "vignette", "--overwrite", dir, target]);
    assert.equal(r.status, 1);
    assert.match(JSON.parse(r.stderr.trim()).message, /is the input photo/);
    intact();
  });

  test("outputs that exist need --overwrite", () => {
    const dir = out("again");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jpg"), "an earlier render");
    const refused = cli(["--preset", "vignette", photos, dir]);
    assert.equal(refused.status, 1);
    assert.match(
      JSON.parse(refused.stderr.trim()).message,
      /1 output already exists .*--overwrite.*--skip-existing/,
    );
    assert.equal(readFileSync(join(dir, "a.jpg"), "utf8"), "an earlier render");
    assert.deepEqual(files(dir), ["a.jpg"]);
    const r = cli(["--preset", "vignette", "--overwrite", photos, dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.notEqual(
      readFileSync(join(dir, "a.jpg"), "utf8"),
      "an earlier render",
    );
  });

  test("a .partial file that was there is left alone", () => {
    const dir = out("partial");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jpg.partial"), "not ours");
    const r = cli(["--preset", "vignette", photos, dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(dir, "a.jpg.partial"), "utf8"), "not ours");
    assert.ok(existsSync(join(dir, "a.jpg")));
    // No temporary file of its own is left behind.
    assert.deepEqual(
      readdirSync(dir).filter((f) => f.startsWith(".")),
      [],
    );
  });

  test("output subfolders that are one folder on disk stop the batch", () => {
    const dir = join(root, "twins");
    mkdirSync(join(dir, "a"), { recursive: true });
    mkdirSync(join(dir, "b"));
    const jpeg = readFileSync(join(photos, "a.jpg"));
    writeFileSync(join(dir, "a", "x.jpg"), jpeg);
    writeFileSync(join(dir, "b", "x.jpg"), jpeg);
    const target = out("twins-out");
    mkdirSync(join(target, "a"), { recursive: true });
    symlinkSync(join(target, "a"), join(target, "b"));
    const r = cli(["--preset", "vignette", "--recursive", dir, target]);
    assert.equal(r.status, 1);
    assert.match(
      r.stderr,
      /a\/x\.jpg and b\/x\.jpg would both be written to .* \(their folders are one folder on disk\)/,
    );
    assert.deepEqual(readdirSync(join(target, "a")), []);
  });

  test("a file that appears at an output's name while rendering is kept", async () => {
    const dir = join(root, "late");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jpg"), readFileSync(join(photos, "a.jpg")));
    const target = out("late-out");
    const run = cliAsync([
      "--script",
      slow("slow.ts", 1500),
      "--json",
      dir,
      target,
    ]);
    // The folder is made just before the check; then the render runs.
    while (!existsSync(target)) {
      await new Promise((r) => setTimeout(r, 20));
    }
    await new Promise((r) => setTimeout(r, 400));
    writeFileSync(join(target, "a.jpg"), "written meanwhile");
    const r = await run;
    assert.equal(r.status, 1, r.stderr);
    const line = JSON.parse(r.stdout.trim().split("\n")[0]);
    assert.equal(line.code, "EXISTS");
    assert.match(line.message, /appeared while rendering.*--overwrite/);
    assert.equal(
      readFileSync(join(target, "a.jpg"), "utf8"),
      "written meanwhile",
    );
    assert.deepEqual(readdirSync(target), ["a.jpg"]);
  });

  test("two batches into one folder never both succeed", async () => {
    const dir = join(root, "race");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.jpg"), readFileSync(join(photos, "a.jpg")));
    const target = out("race-out");
    const slowScript = slow("race.ts", 800);
    const [one, two] = await Promise.all([
      cliAsync(["--script", slowScript, dir, target]),
      cliAsync(["--script", slowScript, dir, target]),
    ]);
    const statuses = [one.status, two.status].sort();
    assert.deepEqual(statuses, [0, 1], one.stderr + two.stderr);
    const loser = one.status === 1 ? one : two;
    assert.match(loser.stderr, /EXISTS|already exists/);
    assert.deepEqual(readdirSync(target), ["a.jpg"]);
    await sharp(join(target, "a.jpg")).metadata();
  });

  test("one photo onto itself is refused", () => {
    const { dir, intact } = originals("self");
    const link = join(dir, "same.jpg");
    symlinkSync(join(dir, "DSC001.jpg"), link);
    const r = cli(["--preset", "vignette", join(dir, "DSC001.jpg"), link]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /<output> is the <input> photo/);
    intact();
  });

  test("usage errors", () => {
    const usage = (args: string[], re: RegExp) => {
      const r = cli(args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, re);
    };
    usage(["--preset", "vignette", photos, "-"], /must be a folder too/);
    usage(
      ["--preset", "vignette", photos, photos],
      /must not be the <input> folder/,
    );
    usage(
      [
        "--preset",
        "vignette",
        "--overwrite",
        "--skip-existing",
        photos,
        out("ow"),
      ],
      /--overwrite or --skip-existing, not both/,
    );
    usage(
      ["--preset", "vignette", "--print-meta", photos, out("pm")],
      /--print-meta is for one photo/,
    );
    usage(
      [
        "--preset",
        "vignette",
        "--jobs",
        "2",
        join(photos, "a.jpg"),
        out("one.jpg"),
      ],
      /need a folder/,
    );
    usage(
      ["--preset", "vignette", "--jobs", "0", photos, out("j0")],
      /--jobs expects a positive/,
    );
    const empty = join(root, "empty");
    mkdirSync(empty);
    const r = cli(["--preset", "vignette", empty, out("none")]);
    assert.equal(r.status, 1);
    assert.match(JSON.parse(r.stderr.trim()).message, /no photos in/);
  });
});
