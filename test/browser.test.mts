/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The browser runner (runInScope, the ctx.filter fallback), driven from Node:
// node:vm stands in for the Worker's global scope and @napi-rs/canvas for
// OffscreenCanvas. Both sides draw with Skia here, so the browser path must
// match the server's pixels; the filter fallback must come close to them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, test } from "node:test";
import vm from "node:vm";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";

import shader from "../dist/index.js";
import scope from "../dist/internal-scope.js";
import * as fx from "./fixtures.mts";

const { runShader, registerFont, ScriptError } = shader;
const {
  runInScope,
  applyFilter,
  supportsFilter,
  normalizeMeta,
  DEFAULT_LIMITS,
  locate,
} = scope;

const SCRIPT_URL = "blob:null/0f0e5c1a-test";

const FAMILIES = [...new Set(fx.FONTS.map(([family]) => family))];

let photo: Buffer;
let source: { image: unknown; width: number; height: number };

const decode = async (buf: Buffer, maxDim = 600) => {
  const { data, info } = await sharp(buf)
    .rotate()
    .resize({ width: maxDim, height: maxDim, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const c = createCanvas(info.width, info.height);
  const x = c.getContext("2d");
  const id = x.createImageData(info.width, info.height);
  id.data.set(data);
  x.putImageData(id, 0, 0);
  return { image: c, width: info.width, height: info.height };
};

const host = () => {
  const global: Record<string, unknown> = {};
  const context = vm.createContext(global);
  return {
    global,
    // As the Worker does it: an indirect eval in the global scope.
    evaluate: (code: string, filename: string) => {
      context.__code = `${code}\n//# sourceURL=${filename}`;
      return vm.runInContext("(0, eval)(__code)", context);
    },
    createCanvas: (w: number, h: number) => createCanvas(w, h),
    // As the Worker runs the user's script: a classic script with a blob:
    // URL for a name, found again in stack traces by that name.
    runScript: (code: string) => {
      vm.runInContext(code, context, { filename: SCRIPT_URL });
    },
    locate: (err: unknown) => locate(err, SCRIPT_URL),
  };
};

const scoped = (code: string, extra: Record<string, unknown> = {}) =>
  runInScope(host(), {
    code,
    seed: "s",
    source,
    stickers: {},
    meta: normalizeMeta(null, source.width, source.height),
    limits: { ...DEFAULT_LIMITS, allowedFonts: FAMILIES },
    nativeFilter: true,
    ...extra,
  });

const expectCode = (fn: () => unknown, expected: string) => {
  try {
    fn();
  } catch (e) {
    assert.ok(
      e instanceof ScriptError || (e as Error).name === "ScriptError",
      String(e),
    );
    assert.equal((e as { code: string }).code, expected, (e as Error).message);
    return e as InstanceType<typeof ScriptError>;
  }
  throw new Error("the script was NOT blocked");
};

const pixels = async (img: Buffer | { toBuffer(t: string): Buffer }) =>
  (await sharp(Buffer.isBuffer(img) ? img : img.toBuffer("image/png"))
    .ensureAlpha()
    .raw()
    .toBuffer()) as Buffer;

// Mean absolute difference per channel, 0..255.
const diff = (a: Buffer, b: Buffer) => {
  assert.equal(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
};

before(async () => {
  for (const [family, file] of fx.FONTS) {
    registerFont(family, file);
  }
  photo = await fx.exifJpeg();
  source = await decode(photo);
});

describe("browser runner", () => {
  for (const [file, path] of fx.allScripts()) {
    if (file === "sticker.ts") {
      continue;
    }
    test(`${file} matches the server`, async () => {
      const code = readFileSync(path, "utf8");
      const server = await runShader({
        image: photo,
        code,
        seed: "s",
        limits: { maxDim: 600 },
      });
      // The same meta the server's script saw: the browser reads no EXIF.
      const browser = scoped(code, { meta: server.meta });
      assert.equal(browser.canvas.width, server.width);
      assert.equal(browser.canvas.height, server.height);
      const d = diff(await pixels(server.image), await pixels(browser.canvas));
      assert.ok(d < 1, `mean difference ${d.toFixed(3)}`);
    });
  }

  test("a size() over the limits is fitted like on the server", async () => {
    const limits = { maxDim: 600, maxOutputDim: 500, maxOutputPixels: 200_000 };
    const probe = `${fx.IMPORT}\nexport default defineShader({\n  size: ({ image }) => ({ width: image.width * 2, height: image.height }),\n  edit(ctx, { image }) { console.log(image.width + "x" + image.height); ctx.drawImage(image, 0, 0); },\n});`;
    for (const code of [
      probe,
      ...["polaroid.ts", "crt-tv.ts", "film-strip.ts", "info-strip.ts"].map(
        (f) => readFileSync(fx.scriptPath(f), "utf8"),
      ),
    ]) {
      const server = await runShader({ image: photo, code, seed: "s", limits });
      const browser = scoped(code, {
        meta: server.meta,
        limits: { ...DEFAULT_LIMITS, allowedFonts: FAMILIES, ...limits },
      });
      assert.ok(
        server.width * server.height <= 200_000 &&
          Math.max(server.width, server.height) <= 500,
      );
      assert.equal(browser.canvas.width, server.width);
      assert.equal(browser.canvas.height, server.height);
      assert.deepEqual(browser.logs, server.logs);
      const d = diff(await pixels(server.image), await pixels(browser.canvas));
      assert.ok(d < 1, `mean difference ${d.toFixed(3)}`);
    }
  });

  test("edit and size declared elsewhere work like on the server", () => {
    const r = scoped(
      `${fx.IMPORT}\nconst grow = ({ image }: { image: { width: number; height: number } }) => ({ width: image.width, height: image.height + 10 });\nexport default defineShader({ size: grow, edit: (ctx) => { console.log('ran') } });`,
    );
    assert.equal(r.canvas.height, source.height + 10);
    assert.deepEqual(r.logs, [{ level: "log", msg: "ran" }]);
  });

  test("runtime errors keep the TypeScript line", () => {
    const e = expectCode(
      () =>
        scoped(
          `${fx.IMPORT}\ninterface A { x: number }\nexport default defineShader({\n  edit(ctx): void {\n    const a = null as A | null;\n    console.log(a!.x);\n  },\n});`,
        ),
      "SCRIPT_ERROR",
    );
    assert.equal(e.line, 6);
  });

  test("syntax errors are INVALID_SCRIPT with a line", () => {
    const e = expectCode(() => scoped(fx.S("\n  let = ;\n")), "INVALID_SCRIPT");
    assert.equal(e.line, 3);
  });

  test("meta.extra comes from the page's meta", () => {
    const r = scoped(fx.S("console.log(meta.extra.event, meta.taken)"), {
      meta: normalizeMeta({ extra: { event: "Party" } }, 10, 10),
    });
    assert.equal(r.logs[0].msg, "Party null");
    const none = scoped(fx.S("console.log(JSON.stringify(meta.extra))"));
    assert.equal(none.logs[0].msg, "{}");
  });

  test("fontNames and the font size limit match the server", () => {
    const r = scoped(fx.S("console.log(fontNames.join(','))"));
    assert.equal(
      r.logs[0].msg,
      [...FAMILIES, "sans-serif", "serif", "monospace"].join(","),
    );
    scoped(fx.S("c.font = '1000px Inter'; c.font = '0.5px serif'"));
    const e = expectCode(
      () => scoped(fx.S("c.font = '1001px Inter'")),
      "REJECTED",
    );
    assert.match(e.message, /font: size 1001px is outside 0\.\.1000px/);
  });

  test("seeded Math.random", () => {
    const code = fx.S("console.log(Math.random())");
    assert.deepEqual(scoped(code).logs, scoped(code).logs);
    assert.notDeepEqual(scoped(code).logs, scoped(code, { seed: "t" }).logs);
  });

  const H = (name: string, code: string, expected: string) =>
    test(`${name} → ${expected}`, () =>
      expectCode(() => scoped(code), expected));
  H("font not allowed", fx.S("c.font = '20px Comic Sans MS'"), "REJECTED");
  H("fake image", fx.S("c.drawImage({__img:'/etc/passwd'},0,0)"), "REJECTED");
  H("draw-call flood", fx.S("for(;;) c.fillRect(0,0,1,1)"), "REJECTED");
  H("getImageData flood", fx.S("for(;;) c.getImageData(0,0,1,1)"), "REJECTED");
  H(
    "violation caught by script still fails",
    fx.S("try { c.font='9px Wingdings' } catch(e){}"),
    "REJECTED",
  );
  H(
    "size() too large",
    `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 1e5, height: 1e5 }), edit() {} });`,
    "REJECTED",
  );
  H(
    "no edit()",
    `${fx.IMPORT}\nexport default defineShader({});`,
    "INVALID_SCRIPT",
  );
  H(
    "no import",
    "export default defineShader({ edit() {} });",
    "INVALID_SCRIPT",
  );
  H(
    "async edit()",
    `${fx.IMPORT}\nexport default defineShader({ async edit() {} });`,
    "INVALID_SCRIPT",
  );
  H(
    "generator edit() declared by name",
    `${fx.IMPORT}\nfunction* draw() {}\nexport default defineShader({ edit: draw });`,
    "INVALID_SCRIPT",
  );
  H(
    "async edit() made at run time",
    `${fx.IMPORT}\nconst pick = () => async () => { await 0; };\nconst draw = pick();\nexport default defineShader({ edit: draw });`,
    "SCRIPT_ERROR",
  );
  H(
    "generator edit() made at run time",
    `${fx.IMPORT}\nconst pick = () => function* () {};\nconst draw = pick();\nexport default defineShader({ edit: draw });`,
    "SCRIPT_ERROR",
  );
  H("strict mode", fx.S("undeclared = 1;"), "SCRIPT_ERROR");
  H("thrown error", fx.S("throw new Error('boom')"), "SCRIPT_ERROR");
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
  test("shadow and filter in one call → REJECTED with the JavaScript filter too", () => {
    expectCode(
      () =>
        scoped(
          fx.S(
            "c.shadowOffsetX = 5; c.filter = 'sepia(50%)'; c.drawImage(i, 0, 0)",
          ),
          { nativeFilter: false },
        ),
      "REJECTED",
    );
  });

  test("slow drawing stops at timeoutMs → TIMEOUT", () => {
    const t0 = performance.now();
    expectCode(
      () =>
        scoped(
          `${fx.IMPORT}\nexport default defineShader({ size: () => ({ width: 4000, height: 3000 }), edit(c) { c.filter = 'blur(20px)'; for (;;) c.drawImage(c.canvas, 0, 0); } });`,
          {
            limits: {
              ...DEFAULT_LIMITS,
              allowedFonts: FAMILIES,
              timeoutMs: 1500,
            },
          },
        ),
      "TIMEOUT",
    );
    const ms = performance.now() - t0;
    assert.ok(ms < 1500 + fx.OVERRUN_MS, `took ${Math.round(ms)} ms`);
  });
});

describe("ctx.filter fallback", () => {
  test("@napi-rs/canvas applies ctx.filter itself", () => {
    assert.equal(
      supportsFilter((w: number, h: number) => createCanvas(w, h)),
      true,
    );
  });

  const FILTERS = [
    "grayscale(100%)",
    "sepia(80%)",
    "saturate(160%) contrast(120%)",
    "hue-rotate(90deg)",
    "invert(100%)",
    "brightness(130%)",
    "opacity(50%)",
    "blur(4px)",
    "grayscale(100%) blur(2px)",
  ];
  for (const filter of FILTERS) {
    test(`${filter}: fallback close to native`, async () => {
      const code = fx.S(
        `c.fillStyle = '#123'; c.fillRect(0, 0, i.width, i.height); c.filter = '${filter}'; c.drawImage(i, 0, 0);`,
      );
      const native = await pixels(scoped(code).canvas);
      const fallback = await pixels(
        scoped(code, { nativeFilter: false }).canvas,
      );
      const d = diff(native, fallback);
      assert.ok(d < 1, `mean difference ${d.toFixed(3)}`);
    });
  }

  test("filter set inside save() is undone by restore()", async () => {
    const code = fx.S(
      "c.save(); c.filter = 'invert(100%)'; c.restore(); c.drawImage(i, 0, 0);",
    );
    const native = await pixels(scoped(code).canvas);
    const fallback = await pixels(scoped(code, { nativeFilter: false }).canvas);
    assert.ok(diff(native, fallback) < 0.5);
  });

  test("filtered drawing keeps globalAlpha and compositing", async () => {
    const code = fx.S(
      "c.drawImage(i, 0, 0); c.globalAlpha = 0.5; c.globalCompositeOperation = 'multiply'; c.filter = 'sepia(100%)'; c.drawImage(i, 0, 0);",
    );
    const native = await pixels(scoped(code).canvas);
    const fallback = await pixels(scoped(code, { nativeFilter: false }).canvas);
    const d = diff(native, fallback);
    assert.ok(d < 1, `mean difference ${d.toFixed(3)}`);
  });

  test("lomo with the fallback stays close", async () => {
    const code = readFileSync(fx.scriptPath("lomo.ts"), "utf8");
    const native = await pixels(scoped(code).canvas);
    const fallback = await pixels(scoped(code, { nativeFilter: false }).canvas);
    const d = diff(native, fallback);
    assert.ok(d < 1, `mean difference ${d.toFixed(3)}`);
  });

  test("the fallback counts as used only when a filter draws", () => {
    const plain = scoped(fx.S("c.drawImage(i, 0, 0);"), {
      nativeFilter: false,
    });
    assert.equal(plain.filterFallbackUsed, false);
    const reset = scoped(
      fx.S("c.filter = 'sepia(50%)'; c.filter = 'none'; c.drawImage(i, 0, 0);"),
      { nativeFilter: false },
    );
    assert.equal(reset.filterFallbackUsed, false);
    const used = scoped(
      fx.S("c.filter = 'sepia(50%)'; c.drawImage(i, 0, 0);"),
      {
        nativeFilter: false,
      },
    );
    assert.equal(used.filterFallbackUsed, true);
    const native = scoped(
      fx.S("c.filter = 'sepia(50%)'; c.drawImage(i, 0, 0);"),
    );
    assert.equal(native.filterFallbackUsed, false);
  });

  test("applyFilter: grayscale, invert, opacity", () => {
    const p = new Uint8ClampedArray([200, 50, 10, 255]);
    applyFilter(p, 1, 1, "grayscale(100%)");
    assert.ok(p[0] === p[1] && p[1] === p[2], String(p));
    const w = new Uint8ClampedArray([255, 255, 255, 255]);
    applyFilter(w, 1, 1, "invert(100%)");
    assert.deepEqual([...w], [0, 0, 0, 255]);
    const o = new Uint8ClampedArray([10, 20, 30, 200]);
    applyFilter(o, 1, 1, "opacity(50%)");
    assert.equal(o[3], 100);
  });
});
