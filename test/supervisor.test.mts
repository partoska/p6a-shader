/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import shader from "../dist/index.js";
import * as fx from "./fixtures.mts";

const image = fx.landscape(320, 200);
const job = { image, code: fx.S("c.drawImage(i, 0, 0)") };

test("direct and supervised jobs share pixels, seeded randomness and job assets", async () => {
  const withAssets = {
    image,
    seed: "repeatable",
    code: fx.S(`
      c.drawImage(i, 0, 0);
      c.font = '24px Body';
      c.fillText('hello', 20, 42);
      c.drawImage(sticker("heart"), 50, 50);
      console.log(fontNames.join(","), stickerNames.join(","), Math.random());
    `),
    fonts: { Body: [fx.FONTS[2][1], fx.FONTS[3][1]] },
    stickers: { heart: fx.heart() },
  };
  const supervised = await shader.runShader(withAssets);
  const direct = await shader.runShaderDirect(withAssets);
  assert.ok(Buffer.isBuffer(supervised.image));
  assert.equal(supervised.image.buffer.byteLength, supervised.image.length);
  assert.deepEqual(supervised.image, direct.image);
  assert.deepEqual(supervised.logs, direct.logs);
  assert.match(supervised.logs[0].msg, /^Body,.* heart /);
  assert.deepEqual(shader.registeredFonts(), []);
  const next = await shader.runShader({
    image,
    code: fx.S("console.log(fontNames, stickerNames)"),
  });
  assert.doesNotMatch(next.logs[0].msg, /Body|heart/);
});

test("both modes keep the sandbox, source locations, logs and stats", async () => {
  const code = fx.S(
    "console.log(typeof process, typeof require); throw new Error('test')",
  );
  for (const run of [shader.runShader, shader.runShaderDirect]) {
    await assert.rejects(run({ ...job, code }), (e) => {
      assert.ok(e instanceof shader.ScriptError);
      assert.equal(e.code, "SCRIPT_ERROR");
      assert.equal(e.line, 2);
      assert.equal(e.logs[0].msg, "undefined undefined");
      assert.equal(typeof e.stats?.ops, "number");
      return true;
    });
  }
});

test("a very large thrown message keeps the script error and its line", async () => {
  await assert.rejects(
    shader.runShader({
      image,
      code: fx.S("throw new Error('x'.repeat(2_000_000))"),
    }),
    { name: "ScriptError", code: "SCRIPT_ERROR", line: 2 },
  );
});

test("supervised jobs reject bad assets as caller errors", async () => {
  for (const assets of [
    { fonts: { Example: "missing.ttf" } },
    { stickers: { star: Buffer.from("broken") } },
  ]) {
    await assert.rejects(shader.runShader({ ...job, ...assets }), {
      name: "ScriptError",
      code: "BAD_INPUT",
    });
  }
});

test("the queue honors a one-job memory budget and advances after failure", async (t) => {
  t.mock.method(process, "constrainedMemory", () => 1024 ** 3);
  const spawn = t.mock.method(childProcess, "spawn");
  const jobs = [
    shader.runShader(job),
    shader.runShader({ ...job, image: Buffer.from("broken") }),
    shader.runShader(job),
  ];
  assert.equal(spawn.mock.callCount(), 1);
  const [first, bad, last] = await Promise.allSettled(jobs);
  assert.equal(first.status, "fulfilled");
  assert.equal(bad.status, "rejected");
  assert.equal(bad.reason.code, "BAD_INPUT");
  assert.equal(last.status, "fulfilled");
  assert.equal(spawn.mock.callCount(), jobs.length);
});

// Put a stand-in next to a private copy of the built library. Exercise real
// child exits and pipes without any fault injection hook in the package.
test("a lost, stuck or malformed renderer fails one job without a direct retry", async (t) => {
  const root = join(import.meta.dirname, "..");
  mkdirSync(join(root, "out"), { recursive: true });
  const dir = mkdtempSync(join(root, "out", "supervision-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = join(dir, "index.js");
  copyFileSync(join(root, "dist", "index.js"), entry);
  const lib: typeof shader = createRequire(import.meta.url)(entry);
  const stub = (source: string) =>
    writeFileSync(join(dir, "renderer.js"), source);
  const reject = async (code: string, message: RegExp) => {
    await assert.rejects(lib.runShader(job), (e) => {
      assert.ok(e instanceof lib.ScriptError);
      assert.equal(e.code, code);
      assert.match(e.message, message);
      return true;
    });
  };

  stub('process.kill(process.pid, "SIGKILL")');
  await reject("ERROR", /crashed|exited/);
  stub('process.stdout.write("bogus\\n")');
  await reject("ERROR", /Invalid response/);
  stub('process.stdout.write("x".repeat(1024 * 1024 + 1))');
  await reject("ERROR", /Invalid response/);
  stub(
    'process.stdout.write(JSON.stringify({ result: { width: 1, height: 1, logs: [] }, bytes: 42 }) + "\\nshort")',
  );
  await reject("ERROR", /Invalid response/);

  // A native crash says why only on stderr: its end is in the message.
  stub(
    'process.stderr.write("x".repeat(8000) + "\\nFATAL: out of luck\\n"); process.kill(process.pid, "SIGKILL")',
  );
  await assert.rejects(lib.runShader(job), (e) => {
    assert.match(e.message, /crashed \(SIGKILL\): x+\nFATAL: out of luck$/);
    assert.ok(e.message.length < 4200);
    return true;
  });

  // A whole error reply stands when the renderer then fails to exit
  // cleanly, as isolated-vm can after a script hit its memory limit.
  stub(`
    process.stdout.write(JSON.stringify({ error: { code: "MEMORY", message: "Memory limit exceeded", line: null, column: null, logs: [] } }) + "\\n",
      () => process.kill(process.pid, "SIGSEGV"));
  `);
  await reject("MEMORY", /Memory limit exceeded/);
  stub(`
    const image = Buffer.from("not really a jpeg");
    process.stdout.write(JSON.stringify({ result: { api: 1, width: 1, height: 1, mime: "image/jpeg", logs: [] }, bytes: image.length }) + "\\n");
    process.stdout.write(image, () => process.exit(3));
  `);
  // A success does not: the renderer may have died before finishing.
  await reject("ERROR", /exited with 3/);
  stub(`
    process.stdout.write(JSON.stringify({ result: { api: 1, width: 1, height: 1, mime: "image/jpeg", logs: [] }, bytes: 1 }) + "\\nx",
      () => process.kill(process.pid, "SIGSEGV"));
  `);
  await reject("ERROR", /crashed \(SIGSEGV\)/);

  stub("setInterval(() => {}, 1000)");
  const old = process.env.P6A_SHADER_KILL_GRACE_MS;
  try {
    process.env.P6A_SHADER_KILL_GRACE_MS = "-14800";
    await reject("TIMEOUT", /killed after/);
  } finally {
    if (old === undefined) {
      delete process.env.P6A_SHADER_KILL_GRACE_MS;
    } else {
      process.env.P6A_SHADER_KILL_GRACE_MS = old;
    }
  }

  stub(`
    if (process.env.P6A_PRIVATE_TEST || process.env.NODE_OPTIONS || !process.execArgv.includes("--no-node-snapshot")) process.exit(91);
    require(${JSON.stringify(join(root, "dist", "renderer.js"))});
  `);
  process.env.P6A_PRIVATE_TEST = "private";
  try {
    const result = await lib.runShader(job);
    assert.equal(result.width, 320);
  } finally {
    delete process.env.P6A_PRIVATE_TEST;
  }
});
