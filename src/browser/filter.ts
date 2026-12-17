/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The CSS filter functions scripts may put in ctx.filter, done on pixels, for
// browsers whose canvas ignores ctx.filter (Safari, at least on
// OffscreenCanvas). Formulas from the Filter Effects spec.

import type { Ctx2D } from "../core/replay";

type Matrix = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const amount = (arg: string): number =>
  arg.endsWith("%") ? Number(arg.slice(0, -1)) / 100 : Number(arg);

const grayscale = (a: number): Matrix => {
  const g = 1 - clamp01(a);
  return [
    0.2126 + 0.7874 * g,
    0.7152 - 0.7152 * g,
    0.0722 - 0.0722 * g,
    0.2126 - 0.2126 * g,
    0.7152 + 0.2848 * g,
    0.0722 - 0.0722 * g,
    0.2126 - 0.2126 * g,
    0.7152 - 0.7152 * g,
    0.0722 + 0.9278 * g,
  ];
};

const sepia = (a: number): Matrix => {
  const g = 1 - clamp01(a);
  return [
    0.393 + 0.607 * g,
    0.769 - 0.769 * g,
    0.189 - 0.189 * g,
    0.349 - 0.349 * g,
    0.686 + 0.314 * g,
    0.168 - 0.168 * g,
    0.272 - 0.272 * g,
    0.534 - 0.534 * g,
    0.131 + 0.869 * g,
  ];
};

const saturate = (s: number): Matrix => [
  0.213 + 0.787 * s,
  0.715 - 0.715 * s,
  0.072 - 0.072 * s,
  0.213 - 0.213 * s,
  0.715 + 0.285 * s,
  0.072 - 0.072 * s,
  0.213 - 0.213 * s,
  0.715 - 0.715 * s,
  0.072 + 0.928 * s,
];

const hueRotate = (deg: number): Matrix => {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
  ];
};

const applyMatrix = (p: Uint8ClampedArray, m: Matrix): void => {
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i];
    const g = p[i + 1];
    const b = p[i + 2];
    p[i] = m[0] * r + m[1] * g + m[2] * b;
    p[i + 1] = m[3] * r + m[4] * g + m[5] * b;
    p[i + 2] = m[6] * r + m[7] * g + m[8] * b;
  }
};

// Per channel: v' = v * slope + intercept (on 0..255).
const applyLinear = (
  p: Uint8ClampedArray,
  slope: number,
  intercept: number,
  alpha = false,
): void => {
  for (let i = 0; i < p.length; i += 4) {
    if (alpha) {
      p[i + 3] = p[i + 3] * slope + intercept;
    } else {
      p[i] = p[i] * slope + intercept;
      p[i + 1] = p[i + 1] * slope + intercept;
      p[i + 2] = p[i + 2] * slope + intercept;
    }
  }
};

// Box sizes whose three passes approximate a gaussian of `sigma`.
const boxesForGauss = (sigma: number): number[] => {
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) {
    wl--;
  }
  const wu = wl + 2;
  const mIdeal =
    (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return [0, 1, 2].map((i) => (i < m ? wl : wu));
};

// Box blur along rows (dx = 4, run = w) or columns (dx = 4w, run = h), with
// transparent black outside the canvas, as a canvas blur has.
const boxPass = (
  src: Float32Array,
  dst: Float32Array,
  w: number,
  h: number,
  r: number,
  horizontal: boolean,
): void => {
  const scale = 1 / (r + r + 1);
  const lines = horizontal ? h : w;
  const run = horizontal ? w : h;
  const step = horizontal ? 4 : 4 * w;
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * w * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let k = 0; k <= r && k < run; k++) {
        acc += src[base + k * step + c];
      }
      for (let k = 0; k < run; k++) {
        dst[base + k * step + c] = acc * scale;
        const add = k + r + 1;
        if (add < run) {
          acc += src[base + add * step + c];
        }
        const rem = k - r;
        if (rem >= 0) {
          acc -= src[base + rem * step + c];
        }
      }
    }
  }
};

const blur = (
  p: Uint8ClampedArray,
  w: number,
  h: number,
  sigma: number,
): void => {
  if (sigma <= 0) {
    return;
  }
  // Blur premultiplied colours, or transparent pixels darken the edges.
  const a = new Float32Array(p.length);
  const b = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 4) {
    const al = p[i + 3] / 255;
    a[i] = p[i] * al;
    a[i + 1] = p[i + 1] * al;
    a[i + 2] = p[i + 2] * al;
    a[i + 3] = p[i + 3];
  }
  for (const size of boxesForGauss(sigma)) {
    const r = (size - 1) / 2;
    boxPass(a, b, w, h, r, true);
    boxPass(b, a, w, h, r, false);
  }
  for (let i = 0; i < p.length; i += 4) {
    const al = a[i + 3];
    const k = al > 0 ? 255 / al : 0;
    p[i] = a[i] * k;
    p[i + 1] = a[i + 1] * k;
    p[i + 2] = a[i + 2] * k;
    p[i + 3] = al;
  }
};

// Applies a ctx.filter value (already checked by the replayer) to pixels.
export const applyFilter = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  filter: string,
): void => {
  if (filter === "none") {
    return;
  }
  for (const part of filter.trim().split(/\s+/)) {
    const m = part.match(/^([a-z-]+)\((.*)\)$/);
    if (!m) {
      continue;
    }
    const [, name, arg] = m;
    switch (name) {
      case "blur":
        blur(data, width, height, Number.parseFloat(arg));
        break;
      case "grayscale":
        applyMatrix(data, grayscale(amount(arg)));
        break;
      case "sepia":
        applyMatrix(data, sepia(amount(arg)));
        break;
      case "saturate":
        applyMatrix(data, saturate(amount(arg)));
        break;
      case "hue-rotate":
        applyMatrix(data, hueRotate(Number.parseFloat(arg)));
        break;
      case "invert": {
        const a = clamp01(amount(arg));
        applyLinear(data, 1 - 2 * a, 255 * a);
        break;
      }
      case "opacity":
        applyLinear(data, clamp01(amount(arg)), 0, true);
        break;
      case "brightness":
        applyLinear(data, amount(arg), 0);
        break;
      case "contrast": {
        const c = amount(arg);
        applyLinear(data, c, 127.5 * (1 - c));
        break;
      }
    }
  }
};

type CanvasFactory = (w: number, h: number) => { getContext(t: "2d"): Ctx2D };

// Whether the canvas really applies ctx.filter, by drawing with one: Safari
// accepts some values but draws as if there were none.
export const supportsFilter = (create: CanvasFactory): boolean => {
  try {
    const x = create(2, 1).getContext("2d");
    x.filter = "grayscale(100%)";
    if (x.filter !== "grayscale(100%)") {
      return false;
    }
    x.fillStyle = "#ff0000";
    x.fillRect(0, 0, 2, 1);
    const d = x.getImageData(0, 0, 1, 1).data;
    return d[0] === d[1] && d[1] === d[2];
  } catch {
    return false;
  }
};

const DRAWS = new Set([
  "fillRect",
  "strokeRect",
  "fill",
  "stroke",
  "fillText",
  "strokeText",
  "drawImage",
]);
const MAIN_ONLY = new Set([
  "measureText",
  "getImageData",
  "putImageData",
  "createImageData",
  "createLinearGradient",
  "createRadialGradient",
  "createConicGradient",
]);

// A context that behaves like `main` with working ctx.filter. Every state
// change goes to both `main` and `scratch`; a draw while a filter is set
// happens on `scratch`, whose pixels are then filtered and drawn onto `main`
// with main's alpha, shadow, compositing and clip, in the order the spec
// gives: filter, shadow, alpha, compositing.
// onFiltered is called whenever a draw goes through the JavaScript filter.
export const withFilterFallback = (
  main: Ctx2D,
  scratch: Ctx2D,
  onFiltered: () => void = () => {},
): Ctx2D => {
  let filter = "none";
  const saved: string[] = [];
  const width = main.canvas.width;
  const height = main.canvas.height;

  const drawFiltered = (name: string, args: unknown[]) => {
    onFiltered();
    scratch.save();
    scratch.setTransform(1, 0, 0, 1, 0, 0);
    scratch.clearRect(0, 0, width, height);
    scratch.restore();
    scratch.save();
    scratch.globalAlpha = 1;
    scratch.globalCompositeOperation = "source-over";
    scratch.shadowColor = "rgba(0, 0, 0, 0)";
    scratch[name](...args);
    scratch.restore();
    const id = scratch.getImageData(0, 0, width, height);
    applyFilter(id.data, width, height, filter);
    scratch.putImageData(id, 0, 0);
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(scratch.canvas, 0, 0);
    main.restore();
  };

  return new Proxy(
    {},
    {
      get(_, prop) {
        if (typeof prop !== "string") {
          return undefined;
        }
        if (prop === "filter") {
          return filter;
        }
        if (prop === "save") {
          return () => {
            saved.push(filter);
            main.save();
            scratch.save();
          };
        }
        if (prop === "restore") {
          return () => {
            if (saved.length) {
              filter = saved.pop() as string;
            }
            main.restore();
            scratch.restore();
          };
        }
        if (MAIN_ONLY.has(prop)) {
          return main[prop].bind(main);
        }
        if (DRAWS.has(prop)) {
          return (...args: unknown[]) =>
            filter === "none" ? main[prop](...args) : drawFiltered(prop, args);
        }
        const v = main[prop];
        if (typeof v === "function") {
          return (...args: unknown[]) => {
            scratch[prop](...args);
            return main[prop](...args);
          };
        }
        return v;
      },
      set(_, prop, value) {
        if (prop === "filter") {
          filter = value;
        } else if (typeof prop === "string") {
          main[prop] = value;
          scratch[prop] = value;
        }
        return true;
      },
    },
  );
};
