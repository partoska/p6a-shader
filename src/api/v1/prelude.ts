/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// SANDBOX SIDE of script API v1: this code runs before the user's script. It
// builds a Canvas-2D-like `ctx` that only RECORDS operations and ships them to
// the host in batches. The script can tamper with all of it; the host
// validates everything (see core/replay.ts). It is here for convenience, not
// for security.
//
// What the script sees: defineShader(), console, ImageData and a seeded
// Math.random. Everything else comes in the input object its edit() and
// size() get. compile() turns the script's `export default` into an
// assignment to __p6a_shader; __p6a_size() and __p6a_edit() run it.
//
// The host sets these globals first; the prelude takes and deletes them:
//   __META_JSON     {width, height, metaJson, stickers, fonts, seed}
//   __host_flush    (json) => void           replay a batch of operations
//   __host_measure  (text) => TextMetrics    measure with the current font
//   __host_get      (x, y, w, h) => bytes    copy of canvas pixels
//   __host_put      (bytes, w, h, x, y)      write pixels
//   __host_log      (level, message)
// Each is called as `fn.applySync(undefined, args, options)`, the isolated-vm
// Reference API; the browser build wraps plain functions the same way.

const RECORDED_METHODS = [
  "fillRect",
  "strokeRect",
  "clearRect",
  "rect",
  "moveTo",
  "lineTo",
  "arcTo",
  "quadraticCurveTo",
  "bezierCurveTo",
  "translate",
  "rotate",
  "scale",
  "setTransform",
  "transform",
  "resetTransform",
  "beginPath",
  "closePath",
  "save",
  "restore",
  "arc",
  "ellipse",
  "fill",
  "clip",
  "stroke",
  "roundRect",
];

const RECORDED_PROPS = [
  "fillStyle",
  "strokeStyle",
  "lineWidth",
  "globalAlpha",
  "miterLimit",
  "lineDashOffset",
  "font",
  "textAlign",
  "textBaseline",
  "globalCompositeOperation",
  "lineCap",
  "lineJoin",
  "shadowBlur",
  "shadowColor",
  "shadowOffsetX",
  "shadowOffsetY",
  "filter",
  "imageSmoothingEnabled",
  "imageSmoothingQuality",
];

const DEFAULTS = {
  fillStyle: "#000000",
  strokeStyle: "#000000",
  lineWidth: 1,
  globalAlpha: 1,
  miterLimit: 10,
  lineDashOffset: 0,
  font: "10px sans-serif",
  textAlign: "start",
  textBaseline: "alphabetic",
  globalCompositeOperation: "source-over",
  lineCap: "butt",
  lineJoin: "miter",
  shadowBlur: 0,
  shadowColor: "rgba(0, 0, 0, 0)",
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  filter: "none",
  imageSmoothingEnabled: true,
  imageSmoothingQuality: "low",
};

export const PRELUDE_V1 = `
'use strict';
(function () {
  // A global property, not a var: in the browser this code runs in a strict
  // eval, whose vars stay local.
  globalThis.__p6a_shader = null;
  const H = {
    flush: globalThis.__host_flush, measure: globalThis.__host_measure,
    get: globalThis.__host_get, put: globalThis.__host_put, log: globalThis.__host_log,
  };
  const META = JSON.parse(globalThis.__META_JSON);
  for (const k of ['__host_flush', '__host_measure', '__host_get', '__host_put', '__host_log', '__META_JSON'])
    delete globalThis[k];

  // ---- Math.random seeded by the job, so a photo re-renders the same.
  // cyrb128 hashes the seed into the four words of an sfc32 generator.
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  const seed = String(META.seed);
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  let a = (h1 ^ h2 ^ h3 ^ h4) >>> 0, b = (h2 ^ h1) >>> 0, c = (h3 ^ h1) >>> 0, d = (h4 ^ h1) >>> 0;
  Math.random = function random() {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };

  // ---- console -> host log (capped on both sides)
  const fmt = (v) => {
    if (typeof v === 'string') return v;
    try { return JSON.stringify(v) ?? String(v); } catch (_) { return String(v); }
  };
  const mk = (level) => (...args) => {
    H.log.applySync(undefined, [level, args.map(fmt).join(' ').slice(0, 500)]);
  };
  globalThis.console = Object.freeze({ log: mk('log'), info: mk('info'), warn: mk('warn'),
                                       error: mk('error'), debug: mk('debug') });

  // ---- ImageData shim
  class ImageData {
    constructor(a, b, c) {
      if (a instanceof Uint8ClampedArray) {
        this.data = a; this.width = b; this.height = c === undefined ? a.length / 4 / b : c;
      } else {
        this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4);
      }
    }
  }
  globalThis.ImageData = ImageData;

  // ---- the input object edit() and size() get
  const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const STICKERS = META.stickers;
  const sticker = function sticker(name) {
    name = String(name);
    if (!Object.prototype.hasOwnProperty.call(STICKERS, name))
      throw new Error('Unknown sticker "' + name + '". Available: ' + Object.keys(STICKERS).join(', '));
    return Object.freeze({ __img: 'sticker:' + name, width: STICKERS[name].width, height: STICKERS[name].height });
  };
  const META_OBJ = deepFreeze(JSON.parse(META.metaJson));
  const makeInput = (width, height) => Object.freeze({
    image: Object.freeze({ __img: 'source', width, height }),
    meta: META_OBJ,
    sticker,
    stickerNames: Object.freeze(Object.keys(STICKERS)),
    fontNames: Object.freeze(META.fonts.map(String)),
  });
  // Replaced when the host shrinks the photo to fit size() into the limits.
  let INPUT = makeInput(META.width, META.height);

  // ---- defineShader({ edit, size }): checks the definition, nothing else
  globalThis.defineShader = function defineShader(def) {
    if (!def || typeof def !== 'object')
      throw new TypeError('defineShader() takes an object: { edit(ctx, input) { ... } }');
    for (const k of Object.keys(def))
      if (k !== 'edit' && k !== 'size')
        throw new TypeError('Unknown key "' + k + '" in defineShader(); expected edit and size');
    if (typeof def.edit !== 'function') throw new TypeError('defineShader(): edit must be a function');
    if (def.size !== undefined && typeof def.size !== 'function')
      throw new TypeError('defineShader(): size must be a function');
    return Object.freeze({ edit: def.edit, size: def.size });
  };
  // What compile() cannot see (edit: pick(), a function made at run time):
  // a Promise or an iterator back from edit() or size() means it did not
  // do its work.
  const synchronous = (name, result) => {
    if (result !== null && typeof result === 'object') {
      if (typeof result.then === 'function')
        throw new TypeError(name + '() returned a Promise: it must not be async, and nothing after an await would reach the photo');
      if (typeof result.next === 'function' && typeof result[Symbol.iterator] === 'function')
        throw new TypeError(name + '() returned an iterator: it must not be a generator, which would return without running its body');
    }
    return result;
  };
  const shader = () => {
    const s = __p6a_shader;
    if (!s || typeof s.edit !== 'function')
      throw new TypeError('The script must export default defineShader({ edit(ctx, input) { ... } })');
    return s;
  };
  // size(), as JSON. With a width and height, the host has shrunk the photo
  // to that size to fit the output limits: size() and edit() see it.
  globalThis.__p6a_size = function (width, height) {
    const s = shader();
    if (width !== undefined) INPUT = makeInput(width, height);
    return s.size ? JSON.stringify(synchronous('size', s.size(INPUT))) : '';
  };

  // ---- recording ctx, created once the output size is known
  globalThis.__p6a_edit = function (cw, ch) {
    const s = shader();
    const ops = [];
    let gid = 0;
    let dash = [];
    const flush = () => { if (ops.length) { const b = JSON.stringify(ops); ops.length = 0; H.flush.applySync(undefined, [b]); } };
    const push = (op) => { ops.push(op); if (ops.length >= 1000) flush(); };
    const gradient = (kind, args) => {
      const id = ++gid; push(['gradient', id, kind, ...args]);
      return Object.freeze({ __g: id, addColorStop(o, c) { push(['stop', id, o, String(c)]); } });
    };
    const ctx = {
      canvas: Object.freeze({ __img: 'canvas', width: cw, height: ch }),
      drawImage(im, ...a) { push(['drawImage', { img: im && im.__img }, ...a]); },
      fillText(t, x, y, mw) { push(['fillText', String(t), x, y, ...(mw === undefined ? [] : [mw])]); },
      strokeText(t, x, y, mw) { push(['strokeText', String(t), x, y, ...(mw === undefined ? [] : [mw])]); },
      setLineDash(a) { dash = Array.from(a || []); push(['setLineDash', dash]); },
      getLineDash() { return dash.slice(); },
      measureText(t) { flush(); return H.measure.applySync(undefined, [String(t)], { result: { copy: true } }); },
      createLinearGradient(...a) { return gradient('linear', a); },
      createRadialGradient(...a) { return gradient('radial', a); },
      createConicGradient(...a) { return gradient('conic', a); },
      createImageData(w, h) {
        if (w && w.data) return new ImageData(w.width, w.height);
        return new ImageData(w, h);
      },
      getImageData(x, y, w, h) {
        flush();
        const data = H.get.applySync(undefined, [x, y, w, h], { result: { copy: true } });
        return new ImageData(data, Math.round(w), Math.round(h));
      },
      putImageData(id, x, y) {
        if (arguments.length > 3) throw new Error('putImageData: only the 3-argument form is supported');
        flush();
        H.put.applySync(undefined, [id && id.data, id && id.width, id && id.height, x, y],
                        { arguments: { copy: true } });
      },
    };
    for (const m of ${JSON.stringify(RECORDED_METHODS)}) ctx[m] = (...a) => { push([m, ...a]); };
    const DEF = ${JSON.stringify(DEFAULTS)};
    for (const p of ${JSON.stringify(RECORDED_PROPS)}) {
      let v = DEF[p];
      Object.defineProperty(ctx, p, { enumerable: true, get: () => v, set: (nv) => {
        v = nv; push(['set', p, nv && nv.__g ? { g: nv.__g } : nv]);
      } });
    }
    synchronous('edit', s.edit(ctx, INPUT));
    flush();
  };
})();
`;

// Run once the prelude and the script are in: size() first, then edit().
// Evaluated in the sandbox; the size expression returns size() as JSON, or
// "" when the shader has none. With a width and height (integers from the
// host), size() is asked again for the photo shrunk to that size.
export const SIZE_V1 = (width?: number, height?: number): string =>
  width === undefined
    ? "__p6a_size()"
    : `__p6a_size(${Math.floor(width)}, ${Math.floor(height ?? 0)})`;

export const EDIT_V1 = (width: number, height: number): string =>
  `__p6a_edit(${width}, ${height});`;
