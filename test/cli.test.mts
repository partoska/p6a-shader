/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The p6a-shader command: arguments, exit codes and what it prints. This is
// the contract a caller such as p6a-util relies on.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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

let dir: string;
let photo: string;

const file = (name: string, content: string | Buffer): string => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
};

const cli = (args: string[], input?: string | Buffer) => {
  const r = spawnSync(CLI, args, { input, maxBuffer: 64 * 1024 * 1024 });
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr.toString("utf8"),
  };
};

const fonts = fx.FONTS.flatMap(([family, path]) => [
  "--font",
  `${family}=${path}`,
]);

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "p6a-shader-"));
  photo = file("photo.jpg", await fx.exifJpeg());
});

describe("p6a-shader", () => {
  test("--version and --help", () => {
    const version = cli(["--version"]).stdout.toString();
    assert.match(version, /^p6a-shader \d+\.\d+\.\d+\n$/);
    assert.equal(cli(["-V"]).stdout.toString(), version);
    const help = cli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout.toString(), /--script <file>/);
    assert.match(help.stdout.toString(), /--direct/);
  });

  test("renders a TypeScript script with repeated --font and --sticker", () => {
    const script = file(
      "s.ts",
      [
        fx.IMPORT,
        "",
        "export default defineShader({",
        "  edit(ctx, { image, meta, sticker }): void {",
        "    ctx.drawImage(image, 0, 0);",
        "    ctx.font = 'italic 40px Lora';",
        "    ctx.fillText('hi', 10, 50);",
        "    ctx.font = 'bold 40px Anton, Inter';",
        "    ctx.fillText('hi', 10, 100);",
        "    ctx.drawImage(sticker('heart'), 100, 100);",
        "    ctx.drawImage(sticker('star'), 300, 100);",
        "    console.log(meta.extra.event, meta.gps?.speedKmh);",
        "  },",
        "});",
      ].join("\n"),
    );
    const out = join(dir, "out.jpg");
    const r = cli([
      "--script",
      script,
      ...fonts,
      "--sticker",
      `heart=${file("heart.png", fx.heart())}`,
      "--sticker",
      `star=${file("star.png", fx.star())}`,
      "--extra-meta",
      '{"event":"Party"}',
      "--location",
      "--seed",
      "m1",
      "--max-dim",
      "600",
      "--json",
      photo,
      out,
    ]);
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout.toString());
    assert.equal(json.api, 1);
    assert.equal(json.width, 600);
    assert.equal(json.mime, "image/jpeg");
    assert.deepEqual(json.logs, [{ level: "log", msg: "Party 42.5" }]);
  });

  test("a script error exits 2 with JSON on stderr", () => {
    const script = file("bad.ts", fx.S("\n  null!.boom;\n"));
    const r = cli(["--script", script, photo, join(dir, "x.jpg")]);
    assert.equal(r.status, 2);
    const err = JSON.parse(r.stderr);
    assert.equal(err.code, "SCRIPT_ERROR");
    assert.equal(err.line, 3);
    assert.ok(Array.isArray(err.logs));
  });

  test("a rejected script exits 2", () => {
    const script = file("font.js", fx.S("c.font = '9px Wingdings'"));
    const r = cli(["--script", script, photo, join(dir, "x.jpg")]);
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stderr).code, "REJECTED");
  });

  test("single renders and --check use a supervisor unless --direct is explicit", () => {
    for (const args of [
      ["--format", "png", photo, join(dir, "timed.png")],
      ["--check"],
    ]) {
      const flags = [
        "--json",
        "--preset",
        "vignette",
        "--timeout",
        "8000",
        ...args,
      ];
      const env = { ...process.env, P6A_SHADER_KILL_GRACE_MS: "-7999" };
      const supervised = spawnSync(CLI, flags, { encoding: "utf8", env });
      assert.equal(supervised.status, 2, supervised.stderr);
      const error = JSON.parse(
        args[0] === "--check" ? supervised.stdout : supervised.stderr,
      );
      assert.equal(error.code, "TIMEOUT");
      assert.match(error.message, /killed after/);
      const direct = spawnSync(CLI, ["--direct", ...flags], {
        encoding: "utf8",
        env,
      });
      assert.equal(direct.status, 0, direct.stderr);
    }
  });

  test("--direct works without the shebang, as node cli.js", () => {
    // Started by node itself, so without --no-node-snapshot: the CLI becomes
    // itself again with the flag, on the same stdin and stdout.
    const node = (args: string[], input?: Buffer) =>
      spawnSync(process.execPath, [CLI, "--direct", ...args], {
        input,
        maxBuffer: 64 * 1024 * 1024,
        encoding: "buffer",
      });
    const r = node(
      ["--preset", "vignette", "--format", "png", "-", "-"],
      readFileSync(photo),
    );
    assert.equal(r.status, 0, r.stderr.toString());
    assert.equal(r.stdout.subarray(1, 4).toString(), "PNG");

    const report = node(["--check", "--preset", "vignette", "--json"]);
    assert.equal(report.status, 0, report.stderr.toString());
    assert.equal(JSON.parse(report.stdout.toString()).ok, true);

    // Its exit code and its error come through unchanged.
    const bad = node([
      "--script",
      file("throws.js", fx.S("throw new Error('boom')")),
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(bad.status, 2);
    assert.equal(JSON.parse(bad.stderr.toString()).code, "SCRIPT_ERROR");
  });

  test("node cli.js --direct stays one process: killing it ends the render", {
    skip: process.platform === "win32" && "no execve on Windows",
  }, async () => {
    const out = join(dir, "orphan.jpg");
    const slow = file(
      "slow-direct.ts",
      fx.S(
        "const t = Date.now(); while (Date.now() - t < 2000) {} c.drawImage(i, 0, 0)",
      ),
    );
    const child = spawn(process.execPath, [
      CLI,
      "--direct",
      "--script",
      slow,
      photo,
      out,
    ]);
    const closed = new Promise((done) => child.on("close", done));
    await new Promise((r) => setTimeout(r, 700));
    child.kill("SIGKILL");
    await closed;
    // A second process, had there been one, would finish and write the file.
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(existsSync(out), false);
  });

  test("a timeout exits 2", () => {
    const script = file("loop.js", fx.S("for(;;){}"));
    const r = cli([
      "--script",
      script,
      "--timeout",
      "1000",
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stderr).code, "TIMEOUT");
  });

  test("a memory hog exits 2, not with a crash", () => {
    const script = file(
      "hog.js",
      fx.S("const a = []; for (;;) a.push(new Array(1e6).fill(1));"),
    );
    const r = cli([
      "--script",
      script,
      "--memory",
      "64",
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stderr).code, "MEMORY");
  });

  test("a bad photo exits 1 with JSON on stderr", () => {
    const script = file("ok.js", fx.S(""));
    const r = cli([
      "--script",
      script,
      file("bad.jpg", "nope"),
      join(dir, "x.jpg"),
    ]);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stderr).code, "BAD_INPUT");
  });

  test("a missing font file exits 1", () => {
    const script = file("ok.js", fx.S(""));
    const r = cli([
      "--script",
      script,
      "--font",
      "X=/no/such/font.ttf",
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stderr).code, "BAD_INPUT");
  });

  test("--json with --print-meta prints one JSON document", () => {
    const r = cli([
      "--preset",
      "vignette",
      "--json",
      "--print-meta",
      photo,
      join(dir, "meta.jpg"),
    ]);
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout.toString());
    assert.equal(json.api, 1);
    assert.equal(typeof json.meta.image.originalWidth, "number");
  });

  test("with --json a usage error is one JSON line, without the help", () => {
    const r = cli(["--json", "--script", "a.js", photo]);
    assert.equal(r.status, 1);
    const err = JSON.parse(r.stderr.toString());
    assert.equal(err.code, "USAGE");
    assert.match(err.message, /expected <input> and <output>/);
    const bogus = cli(["--json", "--bogus"]);
    assert.equal(JSON.parse(bogus.stderr.toString()).code, "USAGE");
  });

  test("usage errors exit 1", () => {
    assert.equal(cli([photo, join(dir, "x.jpg")]).status, 1);
    assert.equal(cli(["--script", "a.js", photo]).status, 1);
    assert.equal(
      cli(["--script", "a.js", "--font", "nopath", photo, join(dir, "x.jpg")])
        .status,
      1,
    );
    assert.equal(
      cli(["--script", "a.js", photo, join(dir, "x.bmp")]).status,
      1,
    );
    assert.equal(cli(["--bogus"]).status, 1);
  });

  test("--list-presets lists every preset with its description", () => {
    const r = cli(["--list-presets"]);
    assert.equal(r.status, 0);
    const lines = r.stdout.toString().trim().split("\n");
    const names = readdirSync(fx.PRESETS_DIR)
      .map((f) => f.replace(/\.ts$/, ""))
      .sort();
    assert.deepEqual(
      lines.map((l) => l.split(/\s+/)[0]),
      names,
    );
    for (const line of lines) {
      assert.match(line, /^[\w-]+ {2,}[A-Z].{8,}$/, `no description: ${line}`);
    }
  });

  test("--init prints a preset exactly as shipped", () => {
    for (const name of ["film-strip", "polaroid"]) {
      const r = cli(["--init", name]);
      assert.equal(r.status, 0);
      assert.equal(
        r.stdout.toString(),
        readFileSync(join(fx.PRESETS_DIR, `${name}.ts`), "utf8"),
      );
    }
  });

  test("--preset renders a built-in script", async () => {
    const out = join(dir, "preset.jpg");
    const r = cli(["--preset", "film-strip", "--json", photo, out]);
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout.toString());
    const m = await sharp(out).metadata();
    assert.equal(m.width, json.width);
    // The film strip is wider than the photo: its sprocket bands and slivers.
    assert.ok(json.width > ((await sharp(photo).metadata()).width ?? 0));
  });

  test("preset usage errors exit 1 and name the presets", () => {
    const unknown = cli(["--preset", "nope", photo, join(dir, "x.jpg")]);
    assert.equal(unknown.status, 1);
    assert.match(
      unknown.stderr,
      /unknown preset "nope"; presets: .*film-strip/,
    );
    assert.equal(cli(["--init", "nope"]).status, 1);
    assert.equal(cli(["--init", "lomo", photo]).status, 1);
    const both = cli([
      "--preset",
      "lomo",
      "--script",
      "a.ts",
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(both.status, 1);
    assert.match(both.stderr, /--script or --preset, not both/);
    assert.match(
      cli([photo, join(dir, "x.jpg")]).stderr,
      /--script or --preset is required/,
    );
  });

  test("--check passes a sound script and writes nothing", () => {
    const r = cli(["--check", "--preset", "polaroid", "--json"]);
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.stdout.toString());
    assert.equal(report.ok, true);
    assert.equal(report.api, 1);
    assert.deepEqual(
      report.trials.map((t: { photo: string; ok: boolean }) => [t.photo, t.ok]),
      [
        ["landscape with EXIF", true],
        ["portrait without EXIF", true],
        ["small panorama without EXIF", true],
      ],
    );
    // The polaroid frame is bigger than the photo.
    assert.ok(report.trials[0].output.width > report.trials[0].input.width);
    const text = cli(["--check", "--preset", "polaroid"]).stdout.toString();
    assert.match(text, /^polaroid: structure ok, API v1\n/);
    assert.match(text, /All trial renders passed/);
  });

  test("--check finds a script that needs EXIF, with its line and logs", () => {
    const script = file(
      "fragile.ts",
      [
        fx.IMPORT,
        "export default defineShader({",
        "  edit(ctx, { image, meta }) {",
        "    ctx.drawImage(image, 0, 0);",
        '    console.log("model", meta.camera?.model);',
        "    ctx.fillText(meta.camera.model, 10, 10);",
        "  },",
        "});",
        "",
      ].join("\n"),
    );
    const r = cli(["--check", "--script", script, "--json"]);
    assert.equal(r.status, 2);
    const report = JSON.parse(r.stdout.toString());
    assert.equal(report.ok, false);
    assert.equal(report.code, "SCRIPT_ERROR");
    assert.equal(report.line, 6);
    assert.match(report.message, /^portrait without EXIF: /);
    const [withExif, without] = report.trials;
    assert.equal(withExif.ok, true);
    assert.deepEqual(withExif.logs, [
      { level: "log", msg: "model iPhone 15 Pro" },
    ]);
    assert.equal(without.ok, false);
    assert.equal(without.line, 6);
    assert.match(
      cli(["--check", "--script", script]).stdout.toString(),
      /portrait without EXIF +800x1200 +SCRIPT_ERROR .* \(line 6:\d+\)/,
    );
  });

  test("--check reports a malformed script without rendering", () => {
    const script = file("shape.ts", "export default 1;\n");
    const r = cli(["--check", "--script", script, "--json"]);
    assert.equal(r.status, 2);
    const report = JSON.parse(r.stdout.toString());
    assert.equal(report.code, "INVALID_SCRIPT");
    assert.equal(report.api, null);
    assert.deepEqual(report.trials, []);
  });

  test("--check usage errors exit 1", () => {
    assert.match(
      cli(["--check", "--preset", "lomo", photo]).stderr,
      /--check needs no photo/,
    );
    assert.match(
      cli(["--check", "--preset", "lomo", "--format", "png"]).stderr,
      /--format is for a render, not --check/,
    );
    assert.equal(cli(["--check"]).status, 1);
  });

  test("--help shows the banner, then the usage", () => {
    const help = cli(["--help"]).stdout.toString();
    assert.match(help, /^\n {3}______ /);
    assert.match(
      help,
      /\nPartoska Shader \(p6a-shader\) v\d+\.\d+\.\d+, <https:/,
    );
    assert.match(help, /\nCopyright \(C\) 2026 Fabrika Charvat s\.r\.o\.\n/);
    assert.match(
      help,
      /Licensed under the MIT License\.\n\nUsage: p6a-shader /,
    );
    // Usage errors stay short: no banner.
    assert.doesNotMatch(cli(["--bogus"]).stderr, /___/);
  });

  test("script from stdin, image to stdout", async () => {
    const r = cli(
      ["--script", "-", "--format", "png", photo, "-"],
      fx.S("c.drawImage(i, 0, 0)"),
    );
    assert.equal(r.status, 0, r.stderr);
    const m = await sharp(r.stdout).metadata();
    assert.equal(m.format, "png");
    assert.equal(m.width, 1200);
  });

  test("an unsupported API version in the import exits 2", () => {
    const script = file("v7.js", fx.S("").replace("/v1", "/v7"));
    const r = cli(["--script", script, photo, join(dir, "x.jpg")]);
    assert.equal(r.status, 2);
    const err = JSON.parse(r.stderr);
    assert.equal(err.code, "INVALID_SCRIPT");
    assert.equal(err.line, 1);
  });

  test("--extra-meta must be a JSON object; --app is gone", () => {
    const script = file("ok.js", fx.S(""));
    for (const args of [
      ["--extra-meta", "[1,2]"],
      ["--extra-meta", "{nope"],
      ["--app", '{"event":"Party"}'],
    ]) {
      const r = cli(["--script", script, ...args, photo, join(dir, "x.jpg")]);
      assert.equal(r.status, 1, args.join(" "));
    }
  });

  test("--api is gone: the script names its version", () => {
    const script = file("ok.js", fx.S(""));
    const r = cli([
      "--script",
      script,
      "--api",
      "1",
      photo,
      join(dir, "x.jpg"),
    ]);
    assert.equal(r.status, 1);
  });
});
