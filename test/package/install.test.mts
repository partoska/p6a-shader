/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import sharp from "sharp";
import { consumer, ROOT, TSC } from "./consumer.mts";

const FONT = join(
  ROOT,
  "node_modules",
  "dejavu-fonts-ttf",
  "ttf",
  "DejaVuSans.ttf",
);
const { dir, pkgDir, name: NAME, readmeBlock, run, write } = consumer("node");

const node = (file: string) => run(process.execPath, [file]);

before(async () => {
  // A photo with a date taken, for the stamp, and a sticker.
  const exif = {
    IFD0: { Make: "Test" },
    IFD2: { DateTimeOriginal: "2026:06:13 19:42:00" },
  };
  write(
    "photo.jpg",
    await sharp({
      create: { width: 800, height: 600, channels: 3, background: "#6a8caf" },
    })
      .withExif(exif)
      .jpeg()
      .toBuffer(),
  );
  write(
    "heart.png",
    await sharp({
      create: { width: 64, height: 64, channels: 4, background: "#e0245e" },
    })
      .png()
      .toBuffer(),
  );
  write("stamp.ts", readmeBlock("## Quick start", "ts"));
});

test("ES module imports name every export", () => {
  write(
    "esm.mjs",
    `import assert from "node:assert/strict";
import { createRequire } from "node:module";
import def, * as lib from "${NAME}";
import checkDef, { check } from "${NAME}/check";
import { defineShader } from "${NAME}/v1";

const cjs = createRequire(import.meta.url)("${NAME}");
assert.deepEqual(Object.keys(lib).filter((k) => k !== "default").sort(), Object.keys(cjs).sort());
assert.equal(def, cjs);
assert.equal(lib.runShader, cjs.runShader);
assert.equal(typeof lib.runShaderDirect, "function");
assert.equal(lib.runShaderDirect, cjs.runShaderDirect);
assert.equal(typeof check, "function");
assert.equal(checkDef.check, check);
assert.equal(check("x").ok, false);
assert.equal(typeof defineShader, "function");
`,
  );
  node("esm.mjs");
});

test("Node package excludes browser and test builds", () => {
  for (const file of [
    "browser.mjs",
    "browser-package",
    "types/browser",
    "internal-scope.js",
    "worker.js",
  ]) {
    assert.equal(existsSync(join(pkgDir, "dist", file)), false, file);
  }
});

test("CommonJS require works for the server entries", () => {
  write(
    "cjs.cjs",
    `const assert = require("node:assert/strict");
const { runShader, check, ScriptError } = require("${NAME}");
const sub = require("${NAME}/check");
assert.equal(typeof runShader, "function");
assert.equal(typeof ScriptError, "function");
assert.equal(typeof sub.check, "function");
assert.equal(check("x").ok, false);
`,
  );
  node("cjs.cjs");
});

test("both formats share one module (registered fonts)", () => {
  write(
    "shared.mjs",
    `import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { registerFont } from "${NAME}";
registerFont("Shared", ${JSON.stringify(FONT)});
const cjs = createRequire(import.meta.url)("${NAME}");
assert.deepEqual(cjs.registeredFonts(), ["Shared"]);
`,
  );
  node("shared.mjs");
});

test("types resolve for import and require", () => {
  write(
    "types/esm.mts",
    `import def, { runShader, check, loadStickers, type ShaderResult } from "${NAME}";
import { check as check2, type CheckResult } from "${NAME}/check";
import { defineShader } from "${NAME}/v1";
const r: Promise<ShaderResult> = runShader({ image: Buffer.alloc(0), code: "" });
const c: CheckResult = check2("");
const s: Promise<Record<string, unknown>> = loadStickers({ a: Buffer.alloc(0) });
// @ts-expect-error stickers are buffers, not paths
loadStickers({ a: "/heart.png" });
void [r, c, s, check, def.runShader, defineShader];
`,
  );
  write(
    "types/cjs.cts",
    `import lib = require("${NAME}");
import sub = require("${NAME}/check");
const r: Promise<lib.ShaderResult> = lib.runShader({ image: Buffer.alloc(0), code: "" });
const c: sub.CheckResult = sub.check("");
const d: Promise<lib.ShaderResult> = lib.runShaderDirect({ image: Buffer.alloc(0), code: "", fonts: { Test: ["regular.ttf", "bold.ttf"] }, stickers: { heart: Buffer.alloc(0) } });
void [r, c, d];
`,
  );
  // The README's library example, against the published types.
  write(
    "types/readme.mts",
    `declare const photoBuffer: Buffer;
declare const code: string;
declare const mediaId: string;
${readmeBlock("## Library (Node)", "ts")}
void result;
export {};
`,
  );
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        target: "ES2023",
        lib: ["ES2023", "DOM", "WebWorker"],
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        noEmit: true,
        types: ["node"],
        typeRoots: [join(ROOT, "node_modules", "@types")],
        skipLibCheck: true,
      },
      include: ["types/*"],
    }),
  );
  run(TSC, ["-p", "tsconfig.json"]);
});

test("the CLI runs the README quick start", async () => {
  run("npx", ["p6a-shader", "--script", "stamp.ts", "photo.jpg", "out.jpg"]);
  const m = await sharp(join(dir, "out.jpg")).metadata();
  assert.equal(m.format, "jpeg");
  assert.equal(m.width, 800);
});

test("npx runs a preset and prints one with --init", async () => {
  run("npx", [NAME, "--preset", "film-strip", "photo.jpg", "preset.jpg"]);
  assert.equal(
    (await sharp(join(dir, "preset.jpg")).metadata()).format,
    "jpeg",
  );
  const init = run("npx", ["p6a-shader", "--init", "film-strip"]);
  assert.equal(
    init,
    readFileSync(
      join(
        dir,
        "node_modules",
        "@partoska",
        "p6a-shader",
        "presets",
        "film-strip.ts",
      ),
      "utf8",
    ),
  );
  const check = JSON.parse(
    run("npx", ["p6a-shader", "--check", "--preset", "film-strip", "--json"]),
  );
  assert.equal(check.ok, true);
  assert.equal(check.trials.length, 3);
});

test("npx renders a folder, each photo in its own process", async () => {
  mkdirSync(join(dir, "batch-in"), { recursive: true });
  writeFileSync(
    join(dir, "batch-in", "one.jpg"),
    readFileSync(join(dir, "photo.jpg")),
  );
  writeFileSync(
    join(dir, "batch-in", "two.jpg"),
    readFileSync(join(dir, "photo.jpg")),
  );
  run("npx", ["p6a-shader", "--preset", "vignette", "batch-in", "batch-out"]);
  for (const name of ["one.jpg", "two.jpg"]) {
    assert.equal(
      (await sharp(join(dir, "batch-out", name)).metadata()).format,
      "jpeg",
    );
  }
});

test("the README library example runs as written", () => {
  const block = readmeBlock("## Library (Node)", "ts")
    .replace("/fonts/Inter-Regular.ttf", FONT)
    .replace("/stickers/heart.png", join(dir, "heart.png"));
  assert.ok(
    block.includes(FONT) && block.includes("heart.png"),
    "the example's paths moved",
  );
  write(
    "library.mjs",
    `import { readFileSync as readFixture } from "node:fs";
import { createRequire } from "node:module";
const photoBuffer = readFixture("photo.jpg");
const code = readFixture("stamp.ts", "utf8");
const mediaId = "IMG_0042";
${block}
if (result.mime !== "image/jpeg" || result.width !== 800 || !result.image.length) {
  throw new Error("unexpected result: " + JSON.stringify({ mime: result.mime, width: result.width }));
}
const native = Object.keys(createRequire(import.meta.url).cache).filter(p => p.endsWith(".node"));
if (native.length) throw new Error("native modules loaded in the host: " + native);
if (!result.meta.taken) throw new Error("the photo's date did not reach the script");
`,
  );
  node("library.mjs");
});
