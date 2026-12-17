/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// HOST SIDE: validates every drawing operation the script recorded and replays
// it on a real canvas. Everything arriving here is attacker-controlled JSON:
// never trust shapes, types, sizes or names. The server and the browser build
// share it, so both accept and reject exactly the same scripts.

import { Violation } from "./errors";
import { GENERIC_FONTS, type Limits } from "./limits";

// ---- Drawing cost rules ----------------------------------------------------
// The time limit is checked between drawing calls, so one call must stay
// cheap enough on the largest canvas. These rules bound it; times are for one
// full-canvas call on 64 MP (@napi-rs/canvas 1.2.1, Apple silicon). With them
// the slowest single call measured is ~3.5 s, which SCRIPT_API.md, README.md
// and SECURITY.md state as how far a run can go past the time limit.
// Scripts see these rules: when you change one, update SCRIPT_API.md,
// types/v1.d.ts and their copies in skills/p6a-shader/references/.
// (The segments in one path are limits.maxPathSegments.)
export const DRAW_RULES = Object.freeze({
  // Functions in one ctx.filter string; each is a pass over the layer
  // (~0.25 s, a blur ~1.7 s). Partoska's presets use up to 4.
  maxFilterFunctions: 5,
  // blur() functions in one filter. Two blurs look like one bigger blur.
  maxFilterBlurs: 1,
  // Largest blur(Npx) radius, in px.
  maxBlurPx: 50,
  // Whether one call may draw with a shadow while a filter is set. Together
  // they cost far more than either: shadow + blur + 9 functions 9.2 s,
  // blur + 9 functions without a shadow 3.7 s, a shadow alone 15 ms.
  shadowWithFilter: false,
});

// How the Node runner makes Skia rasterize as it goes (ReplayOptions.settle):
// after every draw that may be expensive, and after every LIGHT_GROUP cheap
// ones. A cheap draw (solid colour, source-over, no shadow or filter, a path
// of at most LIGHT_PATH segments, a stroke at most LIGHT_LINE_WIDTH wide and
// not dashed) costs at most ~50 ms on 64 MP. Each settle copies the canvas
// (~8 ms on 64 MP, 1.5 ms on 12 MP), so settling after every draw is too slow.
const LIGHT_GROUP = 16;
const LIGHT_PATH = 64;
const LIGHT_LINE_WIDTH = 100;

// The part of CanvasRenderingContext2D the replayer drives. Both
// @napi-rs/canvas and OffscreenCanvas fit it.
// biome-ignore lint/suspicious/noExplicitAny: canvas implementations differ.
export type Ctx2D = any;

const fail = (message: string): never => {
  throw new Violation(message);
};

const MAX_ABS = 1e6;
export const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_ABS;
const isStr = (v: unknown, max = 200): v is string =>
  typeof v === "string" && v.length <= max;
const isColor = (v: unknown): v is string =>
  isStr(v, 64) && /^[#a-zA-Z0-9(),.%\s/+-]+$/.test(v);
const num =
  (min: number, max: number) =>
  (v: unknown): boolean =>
    isNum(v) && v >= min && v <= max;
const oneOf =
  (...xs: unknown[]) =>
  (v: unknown): boolean =>
    xs.includes(v);
const has = (o: object, k: unknown): boolean =>
  typeof k === "string" && Object.hasOwn(o, k);

// Method name -> allowed numbers of numeric arguments.
const NUMERIC_METHODS: Record<string, number[]> = {
  fillRect: [4],
  strokeRect: [4],
  clearRect: [4],
  rect: [4],
  moveTo: [2],
  lineTo: [2],
  arcTo: [5],
  quadraticCurveTo: [4],
  bezierCurveTo: [6],
  translate: [2],
  rotate: [1],
  scale: [2],
  setTransform: [6],
  transform: [6],
  resetTransform: [0],
  beginPath: [0],
  closePath: [0],
  save: [0],
  restore: [0],
};
// arc and ellipse: numbers and an optional boolean "counterclockwise".
const ARC_METHODS: Record<string, number> = { arc: 5, ellipse: 7 };
// fill, clip and stroke: an optional fill rule.
const PATH_METHODS = ["fill", "clip", "stroke"];

export const COMPOSITE_OPS = [
  "source-over",
  "source-in",
  "source-out",
  "source-atop",
  "destination-over",
  "destination-in",
  "destination-out",
  "destination-atop",
  "lighter",
  "copy",
  "xor",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
];

// Checks a ctx.font value; returns why it is not allowed, or null.
export const makeFontCheck = (
  allowedFonts: readonly string[],
  maxPx: number,
) => {
  const allowed = new Set(
    [...allowedFonts, ...GENERIC_FONTS].map((f) => f.toLowerCase()),
  );
  return (v: unknown): string | null => {
    if (!isStr(v, 160)) {
      return "expected a string of at most 160 characters";
    }
    const m = v
      .trim()
      .match(
        /^((?:normal|italic|oblique|bold|bolder|lighter|small-caps|[1-9]00)\s+)*(\d{1,5}(?:\.\d+)?|\.\d+)px\s+(.+)$/i,
      );
    if (!m) {
      return `expected "[style] [weight] <size>px <family>", got ${JSON.stringify(v).slice(0, 80)}`;
    }
    const px = Number(m[2]);
    if (!(px > 0) || px > maxPx) {
      return `size ${m[2]}px is outside 0..${maxPx}px`;
    }
    const unknown = m[3]
      .split(",")
      .map((f) => f.trim().replace(/^["']|["']$/g, ""))
      .find((f) => !allowed.has(f.toLowerCase()));
    return unknown === undefined
      ? null
      : `family ${JSON.stringify(unknown.slice(0, 64))} is not available; see fontNames`;
  };
};

// The CSS filter subset, within DRAW_RULES.
const FILTER_FN =
  /^(blur\((\d{1,3}(?:\.\d+)?)px\)|(?:grayscale|sepia|invert|opacity|saturate|brightness|contrast)\(\d{1,3}(?:\.\d+)?%?\)|hue-rotate\(-?\d{1,3}(?:\.\d+)?deg\))$/;

// Why a ctx.filter value is not allowed, or null when it is.
export const filterProblem = (v: unknown): string | null => {
  if (v === "none") {
    return null;
  }
  if (!isStr(v, 300)) {
    return "must be a string of at most 300 characters";
  }
  const parts = v.trim().split(/\s+/);
  if (parts.length > DRAW_RULES.maxFilterFunctions) {
    return `at most ${DRAW_RULES.maxFilterFunctions} functions`;
  }
  let blurs = 0;
  for (const p of parts) {
    const m = p.match(FILTER_FN);
    if (!m) {
      return `unknown or malformed function ${JSON.stringify(p.slice(0, 40))}`;
    }
    if (m[2] !== undefined) {
      if (++blurs > DRAW_RULES.maxFilterBlurs) {
        return `at most ${DRAW_RULES.maxFilterBlurs} blur()`;
      }
      if (Number(m[2]) > DRAW_RULES.maxBlurPx) {
        return `blur() radius over ${DRAW_RULES.maxBlurPx}px`;
      }
    }
  }
  return null;
};

export const isFilter = (v: unknown): boolean => filterProblem(v) === null;

export interface ReplayState {
  ops: number;
  hostMs: number;
  violation: Violation | null;
}

export interface Replayer {
  replay: (json: unknown) => void;
  // Settles what is still pending (see ReplayOptions.settle), timed.
  finish: () => void;
  state: ReplayState;
}

export interface ReplayOptions {
  // Forces the canvas to draw what it has only recorded so far. Skia
  // (@napi-rs/canvas) records drawing calls and rasterizes them at the next
  // read: without this the real cost of a shadowed, filtered or huge draw
  // lands after the time checks, in the encoder. Each settle copies the
  // surface (~8 ms on 64 MP), so the replayer settles after every draw that
  // may be expensive and after every LIGHT_GROUP cheap ones.
  settle?: () => void;
  // performance.now() past which drawing fails with TIMEOUT.
  deadline?: number;
}

// Path building ops and what they add to a path's segment count.
const PATH_SEGMENTS: Record<string, number> = {
  moveTo: 1,
  lineTo: 1,
  closePath: 1,
  rect: 1,
  quadraticCurveTo: 2,
  bezierCurveTo: 2,
  arcTo: 2,
  arc: 2,
  roundRect: 2,
  ellipse: 3,
};
const DRAWS = new Set([
  "fill",
  "stroke",
  "clip",
  "fillRect",
  "strokeRect",
  "clearRect",
  "fillText",
  "strokeText",
  "drawImage",
]);
// Draws that a shadow and a filter apply to.
const SHADOWED = new Set([
  "fill",
  "stroke",
  "fillRect",
  "strokeRect",
  "fillText",
  "strokeText",
  "drawImage",
]);

// `images` maps the names the script may draw (`source`, `canvas`,
// `sticker:<name>`) to real drawable images.
export const makeReplayer = (
  ctx: Ctx2D,
  images: Record<string, unknown>,
  limits: Limits,
  options: ReplayOptions = {},
): Replayer => {
  const { settle, deadline = Number.POSITIVE_INFINITY } = options;
  const fontProblem = makeFontCheck(limits.allowedFonts, limits.maxFontPx);
  const PROPS: Record<string, "style" | ((v: unknown) => boolean)> = {
    fillStyle: "style",
    strokeStyle: "style",
    lineWidth: num(0, 2000),
    globalAlpha: num(0, 1),
    miterLimit: num(0, 100),
    lineDashOffset: num(-1e4, 1e4),
    font: (v) => fontProblem(v) === null,
    textAlign: oneOf("left", "right", "center", "start", "end"),
    textBaseline: oneOf(
      "top",
      "hanging",
      "middle",
      "alphabetic",
      "ideographic",
      "bottom",
    ),
    globalCompositeOperation: oneOf(...COMPOSITE_OPS),
    lineCap: oneOf("butt", "round", "square"),
    lineJoin: oneOf("round", "bevel", "miter"),
    shadowBlur: num(0, 100),
    shadowColor: isColor,
    shadowOffsetX: num(-1e4, 1e4),
    shadowOffsetY: num(-1e4, 1e4),
    filter: isFilter,
    imageSmoothingEnabled: (v) => typeof v === "boolean",
    imageSmoothingQuality: oneOf("low", "medium", "high"),
  };

  const gradients = new Map<number, unknown>();
  const state: ReplayState = { ops: 0, hostMs: 0, violation: null };
  let pathSegments = 0;
  let unsettled = 0;

  // Whether a draw may cost more than a light one once rasterized. Reads the
  // real context, so save() and restore() are accounted for.
  const heavy = (name: string): boolean =>
    name === "fillText" ||
    name === "strokeText" ||
    name === "drawImage" ||
    name === "clip" ||
    ((name === "fill" || name === "stroke") && pathSegments > LIGHT_PATH) ||
    ctx.shadowBlur > 0 ||
    ctx.shadowOffsetX !== 0 ||
    ctx.shadowOffsetY !== 0 ||
    ctx.filter !== "none" ||
    ctx.globalCompositeOperation !== "source-over" ||
    typeof ctx.fillStyle !== "string" ||
    typeof ctx.strokeStyle !== "string" ||
    ((name === "stroke" || name === "strokeRect") &&
      (ctx.lineWidth > LIGHT_LINE_WIDTH || ctx.getLineDash().length > 0));

  const hasShadow = (): boolean =>
    ctx.shadowBlur > 0 || ctx.shadowOffsetX !== 0 || ctx.shadowOffsetY !== 0;

  const toStyle = (v: unknown): unknown => {
    if (v && typeof v === "object") {
      const id = (v as { g?: unknown }).g;
      if (typeof id === "number" && gradients.has(id)) {
        return gradients.get(id);
      }
    }
    if (!isColor(v)) {
      fail(`invalid color ${JSON.stringify(v)?.slice(0, 60)}`);
    }
    return v;
  };

  const applyOp = (op: unknown): void => {
    if (!Array.isArray(op) || typeof op[0] !== "string") {
      fail("malformed op");
    }
    const [name, ...a] = op as [string, ...unknown[]];

    if (name === "beginPath") {
      pathSegments = 0;
    } else if (has(PATH_SEGMENTS, name)) {
      pathSegments += PATH_SEGMENTS[name];
      if (pathSegments > limits.maxPathSegments) {
        fail(
          `a path has more than ${limits.maxPathSegments} segments (start a new one with beginPath())`,
        );
      }
    }
    if (
      !DRAW_RULES.shadowWithFilter &&
      SHADOWED.has(name) &&
      ctx.filter !== "none" &&
      hasShadow()
    ) {
      fail(
        `${name}: a shadow and a filter cannot be used in the same drawing call (set filter to "none", or shadowBlur and the shadow offsets to 0)`,
      );
    }

    if (has(NUMERIC_METHODS, name)) {
      if (!NUMERIC_METHODS[name].includes(a.length) || !a.every(isNum)) {
        fail(`${name}: bad arguments`);
      }
      ctx[name](...a);
      return;
    }
    if (has(ARC_METHODS, name)) {
      const n = ARC_METHODS[name];
      const nums = a.slice(0, n);
      const rest = a.slice(n);
      if (
        nums.length !== n ||
        !nums.every(isNum) ||
        rest.length > 1 ||
        (rest.length && typeof rest[0] !== "boolean")
      ) {
        fail(`${name}: bad arguments`);
      }
      const r = nums as number[];
      if (name === "arc" && r[2] < 0) {
        fail("arc: negative radius");
      }
      if (name === "ellipse" && (r[2] < 0 || r[3] < 0)) {
        fail("ellipse: negative radius");
      }
      ctx[name](...nums, ...rest);
      return;
    }
    if (PATH_METHODS.includes(name)) {
      if (
        a.length > 1 ||
        (a.length && !["nonzero", "evenodd"].includes(a[0] as string))
      ) {
        fail(`${name}: bad arguments`);
      }
      if (name === "stroke") {
        ctx.stroke();
      } else {
        ctx[name](...a);
      }
      return;
    }
    switch (name) {
      case "roundRect": {
        const [x, y, w, h, r] = a;
        const radii = Array.isArray(r) ? r : [r === undefined ? 0 : r];
        if (
          a.length < 4 ||
          a.length > 5 ||
          ![x, y, w, h].every(isNum) ||
          radii.length > 4 ||
          !radii.every((v) => isNum(v) && v >= 0)
        ) {
          fail("roundRect: bad arguments");
        }
        ctx.roundRect(x, y, w, h, Array.isArray(r) ? radii : radii[0]);
        return;
      }
      case "setLineDash": {
        const [arr] = a;
        if (
          !Array.isArray(arr) ||
          arr.length > 16 ||
          !arr.every((v) => isNum(v) && v >= 0 && v <= 1e4)
        ) {
          fail("setLineDash: bad arguments");
        }
        ctx.setLineDash(arr);
        return;
      }
      case "fillText":
      case "strokeText": {
        const [t, ...n] = a;
        if (!isStr(t, limits.maxTextLength)) {
          fail(
            `${name}: text missing or longer than ${limits.maxTextLength} chars`,
          );
        }
        if (n.length < 2 || n.length > 3 || !n.every(isNum)) {
          fail(`${name}: bad arguments`);
        }
        ctx[name](t, ...n);
        return;
      }
      case "drawImage": {
        const [ref, ...n] = a;
        const key = (ref as { img?: unknown } | null)?.img;
        const im = has(images, key) ? images[key as string] : null;
        if (!im) {
          fail(
            "drawImage: unknown image (use img, ctx.canvas or sticker(name))",
          );
        }
        if (![2, 4, 8].includes(n.length) || !n.every(isNum)) {
          fail("drawImage: bad arguments");
        }
        ctx.drawImage(im, ...n);
        return;
      }
      case "gradient": {
        const [id, kind, ...n] = a;
        const want =
          kind === "linear"
            ? 4
            : kind === "radial"
              ? 6
              : kind === "conic"
                ? 3
                : -1;
        if (!Number.isInteger(id) || n.length !== want || !n.every(isNum)) {
          fail("gradient: bad arguments");
        }
        const v = n as number[];
        if (kind === "radial" && (v[2] < 0 || v[5] < 0)) {
          fail("radial gradient: negative radius");
        }
        if (gradients.size >= 200) {
          fail("too many gradients");
        }
        const g =
          kind === "linear"
            ? ctx.createLinearGradient(...v)
            : kind === "radial"
              ? ctx.createRadialGradient(...v)
              : ctx.createConicGradient(...v);
        gradients.set(id as number, g);
        return;
      }
      case "stop": {
        const [id, offset, color] = a;
        if (
          typeof id !== "number" ||
          !gradients.has(id) ||
          !isNum(offset) ||
          offset < 0 ||
          offset > 1 ||
          !isColor(color)
        ) {
          fail("addColorStop: bad arguments");
        }
        (gradients.get(id as number) as Ctx2D).addColorStop(offset, color);
        return;
      }
      case "set": {
        const [prop, v] = a;
        const rule = has(PROPS, prop) ? PROPS[prop as string] : null;
        if (!rule) {
          fail(`property ${String(prop).slice(0, 40)} not supported`);
        }
        if (rule === "style") {
          ctx[prop as string] = toStyle(v);
          return;
        }
        if (prop === "font") {
          const why = fontProblem(v);
          if (why) {
            fail(`font: ${why}`);
          }
        }
        if (prop === "filter") {
          const why = filterProblem(v);
          if (why) {
            fail(`filter: ${why}`);
          }
        }
        if (!(rule as (v: unknown) => boolean)(v)) {
          fail(
            `${String(prop)}: value not allowed: ${JSON.stringify(v)?.slice(0, 80)}`,
          );
        }
        ctx[prop as string] = v;
        return;
      }
      default:
        fail(`unknown operation ${String(name).slice(0, 40)}`);
    }
  };

  const checkTime = (t0: number): void => {
    const now = performance.now();
    if (now > deadline) {
      throw new Violation(
        `Script ran longer than ${limits.timeoutMs} ms`,
        "TIMEOUT",
      );
    }
    if (state.hostMs + (now - t0) > limits.hostBudgetMs) {
      fail(`drawing took longer than ${limits.hostBudgetMs} ms`);
    }
  };

  // Runs host work, adds its time to hostMs; any error becomes a sticky
  // violation.
  const timed = (work: (t0: number) => void): void => {
    const t0 = performance.now();
    try {
      if (state.violation) {
        // Sticky: a violation the script caught still fails the run.
        throw state.violation;
      }
      work(t0);
    } catch (e) {
      const v =
        e instanceof Violation ? e : new Violation((e as Error).message);
      state.violation ??= v;
      throw v;
    } finally {
      state.hostMs += performance.now() - t0;
    }
  };

  // Called synchronously from the sandbox with a JSON batch of operations.
  const replay = (json: unknown): void =>
    timed((t0) => {
      if (typeof json !== "string" || json.length > 5e6) {
        fail("operation batch too large");
      }
      const ops = JSON.parse(json as string);
      if (!Array.isArray(ops)) {
        fail("malformed batch");
      }
      state.ops += ops.length;
      if (state.ops > limits.maxOps) {
        fail(`more than ${limits.maxOps} drawing operations`);
      }
      for (const op of ops) {
        applyOp(op);
        const name = op[0] as string;
        if (settle && DRAWS.has(name)) {
          if (heavy(name) || ++unsettled >= LIGHT_GROUP) {
            settle();
            unsettled = 0;
          }
        }
        checkTime(t0);
      }
    });

  const finish = (): void =>
    timed((t0) => {
      if (settle && unsettled > 0) {
        settle();
        unsettled = 0;
        checkTime(t0);
      }
    });

  return { replay, finish, state };
};

// Checks a pixel rectangle the script asked for; returns it rounded.
export const pixelRect = (
  x: unknown,
  y: unknown,
  w: unknown,
  h: unknown,
  maxPixels: number,
): [number, number, number, number] => {
  if (![x, y, w, h].every(isNum)) {
    fail("pixel rect: x, y, width, height must be numbers");
  }
  const [rx, ry, rw, rh] = [x, y, w, h].map((v) => Math.round(v as number));
  if (rw < 1 || rh < 1 || rw * rh > maxPixels) {
    fail("pixel rect: invalid size");
  }
  return [rx, ry, rw, rh];
};
