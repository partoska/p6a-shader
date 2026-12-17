/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The server runner, against the built dist/index.js. Every example must
// succeed; every hostile script must fail with the expected code.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import exifReader from "exif-reader";
import sharp from "sharp";

import shader from "../dist/index.js";
import * as fx from "./fixtures.mts";

const {
  runShader,
  loadStickers,
  registerFont,
  check,
  ScriptError,
  DEFAULT_LIMITS,
} = shader;

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "out");

let image: Buffer;
let stickers: Record<string, unknown>;

const run = (job: Record<string, unknown>) =>
  runShader({ image, stickers, ...job });

const px = async (buf: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(buf)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};

const expectCode = async (
  job: Record<string, unknown>,
  expected: string,
): Promise<InstanceType<typeof ScriptError>> => {
  try {
    await run(job);
  } catch (e) {
    assert.ok(e instanceof ScriptError, String(e));
    assert.equal(e.code, expected, `got ${e.code}: ${e.message}`);
    return e;
  }
  throw new Error("the script was NOT blocked");
};

const exifOf = async (buf: Buffer) => {
  const m = await sharp(buf).metadata();
  return m.exif ? exifReader(m.exif) : null;
};

before(async () => {
  mkdirSync(OUT, { recursive: true });
  for (const [family, file] of fx.FONTS) {
    registerFont(family, file);
  }
  image = await fx.exifJpeg();
  stickers = await loadStickers({ star: fx.star(), heart: fx.heart() });
});

describe("examples (must succeed)", () => {
  for (const [file, path] of fx.allScripts()) {
    test(file, async () => {
      const code = readFileSync(path, "utf8");
      const r = await run({ code, metadata: { includeLocation: true } });
      writeFileSync(join(OUT, file.replace(/\.(js|ts)$/, ".png")), r.image);
      assert.ok(r.width > 0 && r.height > 0);
    });
  }
});

describe("behaviour", () => {
  test("five filter functions, and a shadow and a filter in separate calls", async () => {
    const r = await run({
      code: fx.S(
        "c.save(); c.shadowBlur = 20; c.shadowColor = '#000'; c.fillRect(10, 10, 50, 50); c.restore(); c.filter = 'blur(3px) contrast(110%) saturate(110%) sepia(10%) brightness(105%)'; c.drawImage(i, 0, 0); c.filter = 'none'; c.shadowBlur = 20; c.fillRect(80, 10, 50, 50)",
      ),
    });
    assert.ok(r.width > 0);
  });

  test("grayscale: R == G == B", async () => {
    const code = readFileSync(fx.scriptPath("grayscale.js"), "utf8");
    const [r, g, b] = await px((await run({ code })).image, 600, 200);
    assert.ok(r === g && g === b, `${r},${g},${b}`);
  });

  test("border: corner pixel is white", async () => {
    const code = readFileSync(fx.scriptPath("border.ts"), "utf8");
    assert.deepEqual(
      await px((await run({ code })).image, 3, 3),
      [255, 255, 255],
    );
  });

  test("polaroid: size() enlarged the canvas", async () => {
    const code = readFileSync(fx.scriptPath("polaroid.ts"), "utf8");
    const r = await run({ code });
    assert.ok(r.width > 1200 && r.height > 800, `${r.width}x${r.height}`);
  });

  test("EXIF orientation applied (600x400 stored, orientation 6)", async () => {
    const r = await runShader({
      image: await fx.rotatedJpeg(),
      code: fx.S("c.drawImage(i,0,0)"),
    });
    assert.equal(`${r.width}x${r.height}`, "400x600");
  });

  test("downscale to maxDim", async () => {
    const r = await run({
      code: fx.S("c.drawImage(i,0,0)"),
      limits: { maxDim: 512 },
    });
    assert.equal(r.width, 512);
  });

  test("console.log captured and capped", async () => {
    const r = await run({
      code: fx.S(
        'for(let k=0;k<1000;k++) console.log("line", k, {w:i.width});',
      ),
    });
    assert.equal(r.logs.length, 100);
    assert.equal(r.logs[0].msg, 'line 0 {"w":1200}');
  });

  test("stickerNames in the input; no globals for the photo", async () => {
    const r = await run({
      code: fx.S(
        "console.log(stickerNames.join(','), typeof img, typeof globalThis.meta, typeof globalThis.sticker, typeof globalThis.ctx, typeof params)",
      ),
    });
    assert.equal(
      r.logs[0].msg,
      "star,heart undefined undefined undefined undefined undefined",
    );
  });

  test("fontNames: registered families, then the generic ones, frozen", async () => {
    const r = await run({
      code: fx.S(
        "console.log(fontNames.join(','), Object.isFrozen(fontNames))",
      ),
    });
    assert.equal(
      r.logs[0].msg,
      "Inter,Anton,Lora,DejaVu Sans Mono,Noto Color Emoji,sans-serif,serif,monospace true",
    );
    const only = await run({
      code: fx.S("console.log(fontNames.join(','))"),
      limits: { allowedFonts: ["Lora", "lora", "Serif"] },
    });
    assert.equal(only.logs[0].msg, "Lora,Serif,sans-serif,monospace");
  });

  test("font sizes: fractional, up to limits.maxFontPx", async () => {
    await run({
      code: fx.S(
        "c.font = (i.width * 0.0123) + 'px Inter'; c.font = '.5px serif'; c.font = 'bold 1000px Lora'; c.fillText('x', 0, 0)",
      ),
    });
    const e = await expectCode(
      { code: fx.S("c.font = '1000.5px Lora'") },
      "REJECTED",
    );
    assert.match(e.message, /font: size 1000\.5px is outside 0\.\.1000px/);
    await run({
      code: fx.S("c.font = '3000px Inter'"),
      limits: { maxFontPx: 3000 },
    });
    const f = await expectCode(
      { code: fx.S("c.font = '20px Comic Sans MS'") },
      "REJECTED",
    );
    assert.match(
      f.message,
      /family "Comic Sans MS" is not available; see fontNames/,
    );
  });

  test("scripts run in strict mode, as modules do", async () => {
    const e = await expectCode(
      { code: fx.S("undeclared = 1;") },
      "SCRIPT_ERROR",
    );
    assert.match(e.message, /undeclared is not defined/);
  });

  test("edit can be a function declared elsewhere in the script", async () => {
    const r = await run({
      code: `${fx.IMPORT}\nfunction draw(ctx, { image }) { ctx.drawImage(image, 0, 0); console.log("drawn"); }\nexport default defineShader({ edit: draw });`,
    });
    assert.equal(r.logs[0].msg, "drawn");
  });

  test("size() gets the same input as edit()", async () => {
    const r = await run({
      metadata: { extra: { event: "Trip" } },
      code: `${fx.IMPORT}\nexport default defineShader({\n  size({ image, meta, stickerNames }) { return { width: image.width + stickerNames.length, height: meta.extra.event === "Trip" ? 10 : 20 }; },\n  edit() {},\n});`,
    });
    assert.equal(`${r.width}x${r.height}`, "1202x10");
  });

  test("a size() over the output limits is fitted by shrinking the photo", async () => {
    // 1200x800 at maxDim 600 is 600x400; twice as wide is 1200x400, over a
    // 600 px limit, so the photo is shrunk to 300x200 and size() asked again.
    const r = await run({
      code: `${fx.IMPORT}\nexport default defineShader({\n  size: ({ image }) => ({ width: image.width * 2, height: image.height }),\n  edit(ctx, { image, meta }) { console.log(image.width + "x" + image.height + " " + meta.image.originalWidth); ctx.drawImage(image, 0, 0); },\n});`,
      limits: { maxDim: 600, maxOutputDim: 600 },
    });
    assert.equal(`${r.width}x${r.height}`, "600x200");
    assert.equal(r.logs[0].msg, "300x200 1200");
  });

  test("the README gallery renders from img/wedding.jpg as its recipe says", async () => {
    const readme = readFileSync(join(HERE, "..", "README.md"), "utf8");
    const table = readme.slice(
      readme.indexOf("<table>"),
      readme.indexOf("</table>"),
    );
    const shown = [...table.matchAll(/presets\/([\w-]+)\.ts/g)].map(
      (m) => m[1],
    );
    const at = readme.indexOf("To render the gallery yourself");
    assert.ok(at > 0, "the README recipe moved");
    const recipe = readme.slice(at);
    assert.ok(new Set(shown).size >= 10, `gallery scripts: ${shown}`);
    const wedding = readFileSync(join(HERE, "..", "img", "wedding.jpg"));
    for (const name of new Set(shown)) {
      assert.ok(recipe.includes(name), `${name} is not in the README recipe`);
      const r = await runShader({
        image: wedding,
        code: readFileSync(fx.scriptPath(`${name}.ts`), "utf8"),
        seed: "wedding",
        metadata: {
          includeLocation: name === "location-map",
          extra: { event: "Wedding" },
        },
        limits: { allowedFonts: [] },
      });
      assert.ok(r.meta.taken && r.meta.camera, `${name}: no demo EXIF`);
      if (name === "location-map") {
        assert.ok(r.meta.gps, "location-map: no GPS");
      }
    }
  });

  test("the example frames fit small output limits", async () => {
    const limits = { maxDim: 600, maxOutputDim: 500, maxOutputPixels: 200_000 };
    for (const file of [
      "polaroid.ts",
      "crt-tv.ts",
      "film-strip.ts",
      "info-strip.ts",
      "magazine.ts",
    ]) {
      const code = readFileSync(fx.scriptPath(file), "utf8");
      const r = await run({ code, limits });
      assert.ok(
        Math.max(r.width, r.height) <= 500 && r.width * r.height <= 200_000,
        `${file}: ${r.width}x${r.height}`,
      );
    }
  });

  test("runtime error reports the user line", async () => {
    const e = await expectCode(
      { code: fx.S("\n  const x = 1;\n  null.boom;\n") },
      "SCRIPT_ERROR",
    );
    assert.equal(e.line, 4);
  });

  test("prototype pollution stays inside the isolate", async () => {
    await run({ code: fx.S("", "Object.prototype.polluted = 1;\n") });
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  test("constructor-chain escape finds no process or require", async () => {
    const r = await run({
      code: fx.S(
        'console.log(({}).constructor.constructor("return typeof process + typeof require + typeof globalThis.__host_flush")())',
      ),
    });
    assert.equal(r.logs[0].msg, "undefinedundefinedundefined");
  });

  test("jpeg output", async () => {
    const r = await run({
      code: fx.S("c.drawImage(i,0,0)"),
      output: { format: "jpeg", quality: 80 },
    });
    assert.equal(r.mime, "image/jpeg");
    assert.equal(r.image[0], 0xff);
  });

  test("the same seed renders the same, another seed differently", async () => {
    const code = readFileSync(fx.scriptPath("lomo.ts"), "utf8");
    const a = await run({ code, seed: "media-1", limits: { maxDim: 300 } });
    const b = await run({ code, seed: "media-1", limits: { maxDim: 300 } });
    const c = await run({ code, seed: "media-2", limits: { maxDim: 300 } });
    assert.ok(a.image.equals(b.image));
    assert.ok(!a.image.equals(c.image));
  });

  test("Math.random stays in [0, 1)", async () => {
    const r = await run({
      code: fx.S(
        "let lo=1, hi=0; for (let i=0;i<1e5;i++){ const v=Math.random(); lo=Math.min(lo,v); hi=Math.max(hi,v);} console.log(lo >= 0 && hi < 1 && hi > 0.99 && lo < 0.01)",
      ),
    });
    assert.equal(r.logs[0].msg, "true");
  });
});

describe("TypeScript", () => {
  test("types are stripped; interfaces, enums and casts work", async () => {
    const r = await run({
      code: [
        'import { defineShader, type ShaderContext, type ShaderInput } from "@partoska/p6a-shader/v1";',
        'import type { Something } from "elsewhere";',
        "interface Band { h: number; color: string }",
        "enum Corner { TopLeft, BottomRight }",
        "const draw = (ctx: ShaderContext, { image, meta }: ShaderInput): void => {",
        "  const band: Band = { h: image.height * 0.1, color: '#fff' };",
        "  const c = Corner.BottomRight as number;",
        "  ctx.drawImage(image, 0, 0);",
        "  ctx.fillStyle = band.color;",
        "  ctx.fillRect(0, 0, image.width, band.h);",
        "  console.log(c, (meta.camera?.model ?? '') as string);",
        "};",
        "export default defineShader({ edit: draw });",
      ].join("\n"),
    });
    assert.equal(r.logs[0].msg, "1 iPhone 15 Pro");
  });

  test("runtime errors keep the TypeScript line", async () => {
    const e = await expectCode(
      {
        code: [
          fx.IMPORT,
          "interface A {",
          "  x: number;",
          "}",
          "type B = A | null;",
          "export default defineShader({",
          "  edit(ctx): void {",
          "    const b: B = null;",
          "    console.log(b!.x);",
          "  },",
          "});",
        ].join("\n"),
      },
      "SCRIPT_ERROR",
    );
    assert.equal(e.line, 9);
  });

  test("a TypeScript syntax error is INVALID_SCRIPT with its line", async () => {
    const e = await expectCode(
      {
        code: `${fx.IMPORT}\nexport default defineShader({\n  edit(ctx: number {\n  },\n});`,
      },
      "INVALID_SCRIPT",
    );
    assert.equal(e.line, 3);
  });
});

describe("API versions", () => {
  test("the version comes from the import", async () => {
    assert.equal((await run({ code: fx.S("") })).api, 1);
  });

  test("an unsupported version is INVALID_SCRIPT on the import line", async () => {
    const e = await expectCode(
      { code: fx.S("").replace("/v1", "/v99") },
      "INVALID_SCRIPT",
    );
    assert.match(e.message, /Unsupported script API version 99/);
    assert.equal(e.line, 1);
  });
});

describe("script shape", () => {
  const bad = (name: string, code: string, message: RegExp, line?: number) =>
    test(name, async () => {
      const e = await expectCode({ code }, "INVALID_SCRIPT");
      assert.match(e.message, message);
      if (line !== undefined) {
        assert.equal(e.line, line);
      }
    });
  const exp = "export default defineShader({ edit() {} });";

  bad("no import", exp, /must start with import \{ defineShader \}/);
  bad(
    "code before the import",
    `const x = 1;\n${fx.IMPORT}\n${exp}`,
    /must start with import/,
    1,
  );
  bad(
    "another module",
    `import { defineShader } from "fs";\n${exp}`,
    /import only defineShader/,
  );
  bad(
    "a second import",
    `${fx.IMPORT}\nimport fs from "fs";\nexport default defineShader({ edit() { fs; } });`,
    /only defineShader, once/,
    2,
  );
  bad(
    "an aliased import",
    `import { defineShader as d } from "@partoska/p6a-shader/v1";\nexport default d({ edit() {} });`,
    /export its shader as export default defineShader/,
  );
  bad(
    "an aliased import, used",
    `import { defineShader as d } from "@partoska/p6a-shader/v1";\nexport default defineShader({ edit() { d; } });`,
    /by its name/,
  );
  bad("no export", `${fx.IMPORT}\ndefineShader({ edit() {} });`, /must export/);
  bad(
    "a named export",
    `${fx.IMPORT}\nexport const x = 1;\n${exp}`,
    /exports one thing/,
    2,
  );
  bad(
    "a plain object",
    `${fx.IMPORT}\nexport default { edit() {} };`,
    /export its shader as/,
  );
  bad(
    "no edit",
    `${fx.IMPORT}\nexport default defineShader({ size() { return { width: 1, height: 1 }; } });`,
    /needs edit/,
  );
  bad(
    "an unknown key",
    `${fx.IMPORT}\nexport default defineShader({\n  edit() {},\n  params: {},\n});`,
    /Unknown key "params"/,
    4,
  );
  bad(
    "edit that is not a function",
    `${fx.IMPORT}\nexport default defineShader({ edit: 3 });`,
    /edit must be a function/,
  );
  bad(
    "an async edit",
    `${fx.IMPORT}\nexport default defineShader({\n  async edit(ctx) { await 0; },\n});`,
    /edit must not be async/,
    3,
  );
  bad(
    "an async size",
    `${fx.IMPORT}\nexport default defineShader({ size: async () => ({ width: 1, height: 1 }), edit() {} });`,
    /size must not be async/,
  );
  bad(
    "a generator edit",
    `${fx.IMPORT}\nexport default defineShader({ *edit() {} });`,
    /edit must not be a generator/,
  );

  bad(
    "a generator edit declared by name",
    `${fx.IMPORT}\n\nfunction* draw(ctx, { image }) {\n  ctx.drawImage(image, 0, 0);\n}\n\nexport default defineShader({ edit: draw });`,
    /edit must not be a generator/,
    3,
  );
  bad(
    "an async edit declared by name",
    `${fx.IMPORT}\nconst draw = async (ctx) => { await 0; };\nexport default defineShader({ edit: draw });`,
    /edit must not be async/,
    2,
  );

  test("a generator edit made at run time fails when it runs", async () => {
    const e = await expectCode(
      {
        code: `${fx.IMPORT}\nconst pick = () => function* (c) { c.fillRect(0, 0, 1, 1); };\nconst draw = pick();\nexport default defineShader({ edit: draw });`,
      },
      "SCRIPT_ERROR",
    );
    assert.match(e.message, /edit\(\) returned an iterator/);
  });

  test("an async edit defined elsewhere fails when it runs", async () => {
    const e = await expectCode(
      {
        code: `${fx.IMPORT}\nconst pick = () => async (c) => { await 0; c.fillRect(0, 0, 1, 1); };\nconst draw = pick();\nexport default defineShader({ edit: draw });`,
      },
      "SCRIPT_ERROR",
    );
    assert.match(e.message, /edit\(\) returned a Promise/);
  });

  test("an async size defined elsewhere fails when it runs", async () => {
    const e = await expectCode(
      {
        code: `${fx.IMPORT}\nconst pick = () => async () => ({ width: 10, height: 10 });\nconst grow = pick();\nexport default defineShader({ size: grow, edit() {} });`,
      },
      "SCRIPT_ERROR",
    );
    assert.match(e.message, /size\(\) returned a Promise/);
  });

  bad(
    "a spread",
    `${fx.IMPORT}\nconst d = { edit() {} };\nexport default defineShader({ ...d });`,
    /only edit and size/,
  );

  test("export default split over lines keeps the lines", async () => {
    const e = await expectCode(
      {
        code: `${fx.IMPORT}\nexport\ndefault\ndefineShader({\n  edit() {\n    null.x;\n  },\n});`,
      },
      "SCRIPT_ERROR",
    );
    assert.equal(e.line, 6);
  });
});

describe("metadata", () => {
  const dump = fx.S("console.log(JSON.stringify(meta))");
  const metaOf = async (img: Buffer, metadata?: Record<string, unknown>) =>
    (
      await runShader({
        image: img,
        code: dump,
        metadata,
        limits: { maxLogChars: 1e5 },
      })
    ).meta;

  test("date, camera, exposure from EXIF; GPS hidden by default", async () => {
    const m = await metaOf(image);
    assert.equal(m.taken?.local, "2026-06-14T19:42:10");
    assert.equal(m.taken?.offset, "+02:00");
    assert.equal(m.taken?.datetime, "2026-06-14T19:42:10+02:00");
    assert.equal(m.taken?.weekday, 0);
    assert.equal(m.camera?.model, "iPhone 15 Pro");
    assert.equal(m.exposure?.exposureText, "1/250s");
    assert.equal(m.exposure?.fNumber, 1.78);
    assert.equal(m.exposure?.iso, 80);
    assert.equal(m.exposure?.flash, false);
    assert.equal(m.image.originalWidth, 1200);
    assert.equal(m.author?.artist, "Test Author");
    assert.equal(m.gps, null);
  });

  test("gps with includeLocation", async () => {
    const g = (await metaOf(image, { includeLocation: true })).gps;
    assert.ok(g);
    assert.ok(Math.abs(g.lat - 50.0867611) < 1e-6, JSON.stringify(g));
    assert.ok(Math.abs(g.lon - 14.4266667) < 1e-6, JSON.stringify(g));
    assert.equal(g.altitude, 235.1);
    assert.equal(g.speedKmh, 42.5);
    assert.equal(g.direction, 271.5);
    assert.equal(g.timeUtc, "2026-06-14T17:42:10Z");
    assert.equal(g.text, "50.08676° N, 14.42667° E");
  });

  test("a photo without EXIF: sections are null", async () => {
    const m = await metaOf(fx.landscape());
    assert.equal(m.taken, null);
    assert.equal(m.camera, null);
    assert.equal(m.image.format, "png");
    assert.equal(m.image.hasExif, false);
  });

  test("meta.extra passes through; meta is deeply frozen", async () => {
    const r = await run({
      metadata: { extra: { event: "Trip", place: "Prague" } },
      code: fx.S(
        'try { meta.extra.place = "x"; meta.taken.year = 1 } catch (e) {} console.log(meta.extra.event, meta.extra.place, meta.taken.year)',
      ),
    });
    assert.equal(r.logs[0].msg, "Trip Prague 2026");
  });

  test("hostile EXIF strings are cleaned and capped; bad date → null", async () => {
    const m = await metaOf(await fx.hostileExifJpeg());
    // biome-ignore lint/suspicious/noControlCharactersInRegex: testing them.
    assert.ok(!/[\u0000-\u001f]/.test(m.camera?.make ?? ""), m.camera?.make);
    assert.equal(m.author?.artist?.length, 100);
    assert.equal(m.taken, null);
  });

  test("Intl date formatting works inside the sandbox", async () => {
    const r = await run({
      code: fx.S(
        'console.log(new Date(meta.taken.local + "Z").toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "long", timeStyle: "short" }))',
      ),
    });
    assert.equal(r.logs[0].msg, "14 June 2026 at 19:42");
  });

  test("metadata.extra too large → BAD_INPUT", async () => {
    await expectCode(
      {
        code: fx.S(""),
        metadata: { extra: { x: "y".repeat(20000) } },
      },
      "BAD_INPUT",
    );
  });
});

describe("EXIF copied into the JPEG", () => {
  const copy = fx.S("c.drawImage(i,0,0)");

  test("camera and date kept, orientation 1, new size, no thumbnail", async () => {
    const r = await runShader({
      image: await fx.exifRotatedJpeg(),
      code: copy,
      output: { format: "jpeg" },
    });
    const e = await exifOf(r.image);
    assert.ok(e);
    assert.equal(e.Image?.Make, "Apple");
    assert.equal(e.Image?.Model, "iPhone 15 Pro");
    assert.equal(e.Image?.Orientation, 1);
    assert.equal(e.Photo?.PixelXDimension, 400);
    assert.equal(e.Photo?.PixelYDimension, 600);
    assert.equal(e.Photo?.ExposureTime, 0.004);
    assert.equal(e.Thumbnail, undefined);
    // Shown upright: the viewer must not rotate it again.
    const m = await sharp(r.image).metadata();
    assert.equal(`${m.width}x${m.height}`, "400x600");
    assert.equal(m.orientation, 1);
  });

  test("size() changes are reflected in the dimensions", async () => {
    const code = readFileSync(fx.scriptPath("polaroid.ts"), "utf8");
    const r = await run({ code, output: { format: "jpeg" } });
    const e = await exifOf(r.image);
    assert.equal(e?.Photo?.PixelXDimension, r.width);
    assert.equal(e?.Photo?.PixelYDimension, r.height);
  });

  test("GPS only when location is allowed", async () => {
    const without = await exifOf(
      (await run({ code: copy, output: { format: "jpeg" } })).image,
    );
    assert.equal(without?.GPSInfo, undefined);
    const withGps = await exifOf(
      (
        await run({
          code: copy,
          output: { format: "jpeg" },
          metadata: { includeLocation: true },
        })
      ).image,
    );
    assert.equal(withGps?.GPSInfo?.GPSSpeed, 42.5);
  });

  test("exif: false and non-JPEG outputs have none", async () => {
    const off = await run({
      code: copy,
      output: { format: "jpeg", exif: false },
    });
    assert.equal(await exifOf(off.image), null);
    const png = await run({ code: copy, output: { format: "png" } });
    assert.equal((await sharp(png.image).metadata()).exif, undefined);
  });

  test("a photo without EXIF gives a JPEG without EXIF", async () => {
    const r = await runShader({
      image: fx.landscape(),
      code: copy,
      output: { format: "jpeg" },
    });
    assert.equal(await exifOf(r.image), null);
  });
});

describe("check()", () => {
  test("accepts TypeScript with edit and size, and gives the version", () => {
    const r = check(
      `${fx.IMPORT}\nexport default defineShader({\n  size({ image }): { width: number; height: number } { return image; },\n  edit: (ctx): void => {},\n});`,
    );
    assert.equal(r.ok, true, r.message ?? "");
    assert.equal(r.api, 1);
  });

  test("the example scripts pass", () => {
    for (const [file, path] of fx.allScripts()) {
      const r = check(readFileSync(path, "utf8"));
      assert.equal(r.ok, true, `${file}: ${r.message}`);
    }
  });

  test("no edit()", () => {
    const r = check(
      `${fx.IMPORT}\nexport default defineShader({ main() {} });`,
    );
    assert.equal(r.ok, false);
    assert.equal(r.code, "INVALID_SCRIPT");
    assert.equal(r.api, null);
    assert.equal(r.line, 2);
  });

  test("syntax error with line and column", () => {
    const r = check(fx.S("\n  let x = ;\n"));
    assert.equal(r.ok, false);
    assert.equal(r.line, 3);
    assert.equal(r.column, 11);
  });

  test("too large, not text, unknown API", () => {
    assert.equal(check(fx.S(`//${"x".repeat(70_000)}\n`)).ok, false);
    assert.equal(check(42).ok, false);
    assert.equal(check(fx.S("").replace("/v1", "/v2")).ok, false);
  });

  test("never runs the code", () => {
    const r = check(
      fx.S("", "globalThis.__checked = 1; throw new Error('ran');\n"),
    );
    assert.equal(r.ok, true);
    assert.equal((globalThis as Record<string, unknown>).__checked, undefined);
  });
});

describe("hostile scripts (must be blocked)", () => {
  const H = (
    name: string,
    code: string,
    expected: string,
    extra: Record<string, unknown> = {},
  ) =>
    test(`${name} → ${expected}`, () =>
      expectCode({ code, ...extra }, expected));

  H("infinite loop in edit", fx.S("while(true){}"), "TIMEOUT", {
    limits: { timeoutMs: 2000 },
  });
  H("infinite loop at top level", fx.S("", "while(true){}\n"), "TIMEOUT", {
    limits: { timeoutMs: 2000 },
  });
  H(
    "memory bomb (arrays)",
    fx.S("const a=[]; for(;;) a.push(new Array(1e6).fill(1));"),
    "MEMORY",
  );
  H(
    "memory bomb (typed arrays)",
    fx.S("const a=[]; for(;;) a.push(new Uint8Array(5e7));"),
    "MEMORY",
  );
  H(
    "memory bomb (getImageData hoarding, 128 MB cap)",
    fx.S(
      "const a=[]; for(let k=0;k<49;k++) a.push(c.getImageData(0,0,i.width,i.height));",
    ),
    "MEMORY",
    { limits: { memoryMB: 128 } },
  );
  H("require", fx.S("require('fs')"), "SCRIPT_ERROR");
  H("fetch", fx.S("fetch('https://evil.example')"), "SCRIPT_ERROR");
  H("process.env", fx.S("console.log(process.env)"), "SCRIPT_ERROR");
  H("font not registered", fx.S("c.font='20px Comic Sans MS'"), "REJECTED");
  H("font size 0", fx.S("c.font='0px Inter'"), "REJECTED");
  H("negative font size", fx.S("c.font='-20px Inter'"), "REJECTED");
  H("font size in exponent form", fx.S("c.font='1e9px Inter'"), "REJECTED");
  H("huge font size", fx.S("c.font='99999px Inter'"), "REJECTED");
  H("font size past maxFontPx", fx.S("c.font='1001px Inter'"), "REJECTED");
  // The worst text call maxFontPx allows: the longest text of the biggest
  // glyphs with the biggest shadow, across a 64 MP canvas. One call must stay
  // within what the timing tests allow past the limit (fx.OVERRUN_MS); it
  // takes ~0.25 s on Apple silicon.
  test("shadowed text at maxFontPx stays cheap on a big canvas", async () => {
    const calls = 3;
    const r = await run({
      code: `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 8192, height: 7800 }), edit(c) { c.shadowBlur = 100; c.shadowColor = "#000"; c.font = "${DEFAULT_LIMITS.maxFontPx}px Inter"; for (let k = 0; k < ${calls}; k++) c.fillText("\u2588".repeat(500), -8000 + k * 37, 4500); } });`,
      output: { format: "jpeg" },
    });
    const perCall = r.stats.hostDrawMs / calls;
    assert.ok(perCall < fx.OVERRUN_MS, `${Math.round(perCall)} ms per call`);
  });
  H(
    "fake image path",
    fx.S("c.drawImage({__img:'/etc/passwd'},0,0)"),
    "REJECTED",
  );
  H(
    "fake sticker",
    fx.S("c.drawImage(sticker('../../secret'),0,0)"),
    "SCRIPT_ERROR",
  );
  H("10,000-char text", fx.S("c.fillText('x'.repeat(10000),0,10)"), "REJECTED");
  H("draw-call flood", fx.S("for(;;) c.fillRect(0,0,1,1)"), "REJECTED");
  H("expensive shadowBlur", fx.S("c.shadowBlur = 100000"), "REJECTED");
  H("expensive filter blur", fx.S("c.filter = 'blur(500px)'"), "REJECTED");
  H("non-numeric args", fx.S("c.fillRect('0', {}, [], null)"), "REJECTED");
  H(
    "object smuggled into property",
    fx.S("c.filter = { toString(){ return 'blur(1px)' } }"),
    "REJECTED",
  );
  H(
    "forged op batch",
    fx.S("c.drawImage.call(null, {__img:'source'}, 'eval(1)')"),
    "REJECTED",
  );
  H(
    "violation caught by script still fails",
    fx.S("try { c.font='9px Wingdings' } catch(e){}; c.drawImage(i,0,0)"),
    "REJECTED",
  );
  H("getImageData flood", fx.S("for(;;) c.getImageData(0,0,1,1)"), "REJECTED");
  H(
    "path with too many segments",
    fx.S("c.beginPath(); for(let k=0;k<1001;k++) c.lineTo(k,k%7)"),
    "REJECTED",
  );
  H(
    "two blurs in one filter",
    fx.S("c.filter = 'blur(5px) blur(5px)'"),
    "REJECTED",
  );
  H(
    "six functions in one filter",
    fx.S(
      "c.filter = 'contrast(110%) saturate(110%) sepia(10%) brightness(105%) hue-rotate(5deg) invert(1%)'",
    ),
    "REJECTED",
  );
  H(
    "shadow and filter in one call",
    fx.S(
      "c.shadowBlur = 10; c.shadowColor = '#000'; c.filter = 'blur(5px)'; c.fillRect(0, 0, 10, 10)",
    ),
    "REJECTED",
  );
  H(
    "shadow offset and filter in one call",
    fx.S("c.shadowOffsetX = 5; c.filter = 'sepia(50%)'; c.drawImage(i, 0, 0)"),
    "REJECTED",
  );

  // Skia records drawing and rasterizes it later (at encode), so these once
  // ran for minutes after edit() had returned. They must stop near the limit:
  // within one draw call of it.
  const big = (body: string) =>
    `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 8192, height: 7800 }), edit(c) { ${body} } });`;
  const slow = (
    name: string,
    body: string,
    expected: string,
    limits: Record<string, number>,
  ) =>
    test(`${name} → ${expected} near the limit`, async () => {
      const t0 = performance.now();
      const e = await expectCode({ code: big(body), limits }, expected);
      const ms = performance.now() - t0;
      const limit = Math.min(
        limits.timeoutMs ?? 15_000,
        limits.hostBudgetMs ?? 15_000,
      );
      assert.ok(ms < limit + fx.OVERRUN_MS, `took ${Math.round(ms)} ms`);
      assert.ok(
        (e.stats?.hostDrawMs ?? 0) >= limit * 0.9,
        "drawing time not counted",
      );
    });
  slow(
    "shadowed text enlarged by scale()",
    "c.shadowBlur = 100; c.shadowColor = '#000'; c.scale(16, 16); c.font = '999px serif'; for (let k = 0; k < 40; k++) { c.fillText('W'.repeat(500), -500 + k * 2, 560); c.strokeText('@'.repeat(500), -250, 750); }",
    "TIMEOUT",
    { timeoutMs: 2000 },
  );
  slow(
    "huge glyphs through setTransform()",
    "c.setTransform(40, 0, 0, 40, 0, 0); c.font = '999px serif'; for (;;) c.fillText('█'.repeat(500), -500, 560);",
    "TIMEOUT",
    { timeoutMs: 2000 },
  );
  slow(
    "expensive drawing over hostBudgetMs",
    "c.scale(16, 16); c.font = '999px serif'; c.shadowBlur = 100; c.shadowColor = '#000'; for (;;) c.fillText('W'.repeat(500), -500, 560);",
    "REJECTED",
    { hostBudgetMs: 1500 },
  );
  slow(
    "full-canvas fills that each look cheap",
    "c.globalAlpha = 0.5; for (;;) c.fillRect(0, 0, 8192, 7800);",
    "TIMEOUT",
    { timeoutMs: 2000 },
  );
  H(
    "size() too large",
    `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 1e5, height: 1e5 }), edit() {} });`,
    "REJECTED",
  );
  H(
    "size() more than 4x over the limits",
    `${fx.IMPORT}\nexport default defineShader({ size: ({ image }) => ({ width: image.width * 5, height: image.height }), edit() {} });`,
    "REJECTED",
    { limits: { maxOutputDim: 1000 } },
  );
  H(
    "size() that does not shrink with the photo",
    `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 9000, height: 9000 }), edit() {} });`,
    "REJECTED",
  );
  H(
    "size() hook replaced by the script",
    `${fx.IMPORT}\nglobalThis.__p6a_size = () => JSON.stringify({ width: 9000, height: 100 });\nexport default defineShader({ edit() {} });`,
    "REJECTED",
  );
  H(
    "no edit()",
    `${fx.IMPORT}\nexport default defineShader({});`,
    "INVALID_SCRIPT",
  );
  H("syntax error", fx.S("edit( {"), "INVALID_SCRIPT");
  H(
    "defineShader swapped at run time",
    fx.S("", "globalThis.defineShader = (d) => ({ edit: 1 });\n"),
    "SCRIPT_ERROR",
  );
  H(
    "export target reassigned at run time",
    `${fx.S("")}\n__p6a_shader = null;`,
    "SCRIPT_ERROR",
  );
  H("decompression bomb (input over maxInputPixels)", fx.S(""), "BAD_INPUT", {
    limits: { maxInputPixels: 500_000 },
  });
  H("not an image", fx.S(""), "BAD_INPUT", {
    image: Buffer.from("hello"),
  });
  H("script too large", fx.S(`//${"x".repeat(70_000)}\n`), "INVALID_SCRIPT");
});
