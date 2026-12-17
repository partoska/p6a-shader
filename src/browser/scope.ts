/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Runs a script in a JavaScript global scope the caller provides: the browser
// Worker's own (worker.ts), or a node:vm context in the tests. It uses the
// same prelude and replayer as the server, so a script is accepted, rejected
// and drawn the same way; only the rasterizer differs.
//
// This is NOT a sandbox by itself: in the browser, the isolation comes from
// the Worker running inside a sandboxed, opaque-origin iframe (see README).

import { getApi } from "../api";
import { compile } from "../core/compile";
import {
  type LogLine,
  locate,
  ScriptError,
  type Stats,
  Violation,
} from "../core/errors";
import { fontFamilies, type Limits } from "../core/limits";
import type { Meta } from "../core/meta";
import {
  type Ctx2D,
  makeReplayer,
  pixelRect,
  type Replayer,
} from "../core/replay";
import {
  type Dims,
  FIT_ROUNDS,
  fitImage,
  parseSize,
  sizeFits,
  sizeRejected,
} from "../core/size";
import { withFilterFallback } from "./filter";

export interface ScopeCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): Ctx2D;
}

export interface ScopeHost {
  // The global object the script's globals live on.
  global: Record<string, unknown>;
  // Runs code as a script in that global scope; `filename` names it in
  // stack traces (user.js for the script).
  evaluate: (code: string, filename: string) => unknown;
  createCanvas: (width: number, height: number) => ScopeCanvas;
  // Runs the user's script. Default: evaluate(code, "user.js"). The Worker
  // loads it from a blob: URL instead, so that every engine puts a real
  // file name in stack traces (Safari ignores sourceURL in eval).
  runScript?: (code: string) => void;
  // The line and column in the user's script an error comes from. Default:
  // user.js:LINE:COLUMN in its stack.
  locate?: (err: unknown) => { line?: number; column?: number };
}

export interface Drawable {
  image: unknown;
  width: number;
  height: number;
}

export interface ScopeJob {
  code: string;
  seed: string;
  source: Drawable;
  stickers: Record<string, Drawable>;
  meta: Meta;
  limits: Limits;
  // Whether the canvas applies ctx.filter itself.
  nativeFilter: boolean;
}

export interface ScopeResult {
  api: number;
  canvas: ScopeCanvas;
  // Whether ctx.filter was drawn in JavaScript (nativeFilter false and the
  // script drew with a filter).
  filterFallbackUsed: boolean;
  logs: LogLine[];
  stats: Stats;
}

export const runInScope = (host: ScopeHost, job: ScopeJob): ScopeResult => {
  const { limits } = job;
  const t0 = performance.now();
  const logs: LogLine[] = [];
  let logChars = 0;
  let pixelCalls = 0;
  let replayer: Replayer | null = null;
  let ctx: Ctx2D = null;
  let canvas: ScopeCanvas | null = null;
  let filterFallbackUsed = false;

  const stats = (): Stats => ({
    totalMs: Math.round(performance.now() - t0),
    cpuMs: null,
    ops: replayer ? replayer.state.ops : 0,
    hostDrawMs: replayer ? Math.round(replayer.state.hostMs) : 0,
    pixelCalls,
  });

  // Parsing here also gives syntax errors a line, where eval would not.
  const { api: version, js } = compile(job.code, limits.maxCodeBytes);
  const api = getApi(version);

  const vfail = (message: string): never => {
    const v = new Violation(message);
    if (replayer) {
      replayer.state.violation ??= v;
    }
    throw v;
  };
  const sync = (fn: (...args: never[]) => unknown) => ({
    applySync: (_this: unknown, args: unknown[]) =>
      (fn as (...a: unknown[]) => unknown)(...args),
  });
  // Pixels handed to the script are copies made in its own realm.
  const Bytes = host.evaluate(
    "Uint8ClampedArray",
    "host.js",
  ) as Uint8ClampedArrayConstructor;

  const g = host.global;
  const stickerMeta: Record<string, { width: number; height: number }> = {};
  for (const [name, s] of Object.entries(job.stickers)) {
    stickerMeta[name] = { width: s.width, height: s.height };
  }
  g.__META_JSON = JSON.stringify({
    width: job.source.width,
    height: job.source.height,
    metaJson: JSON.stringify(job.meta),
    stickers: stickerMeta,
    fonts: fontFamilies(limits.allowedFonts),
    seed: job.seed,
  });
  g.__host_flush = sync((json: unknown) => replayer?.replay(json));
  g.__host_log = sync((level: unknown, msg: unknown) => {
    if (logs.length >= limits.maxLogLines || logChars >= limits.maxLogChars) {
      return;
    }
    const text = String(msg).slice(0, 500);
    logChars += text.length;
    logs.push({ level: String(level).slice(0, 10), msg: text });
  });
  g.__host_measure = sync((t: unknown) => {
    if (typeof t !== "string" || t.length > limits.maxTextLength) {
      vfail("measureText: text too long");
    }
    const m = ctx.measureText(t);
    return {
      width: m.width,
      actualBoundingBoxAscent: m.actualBoundingBoxAscent,
      actualBoundingBoxDescent: m.actualBoundingBoxDescent,
      actualBoundingBoxLeft: m.actualBoundingBoxLeft,
      actualBoundingBoxRight: m.actualBoundingBoxRight,
    };
  });
  g.__host_get = sync((x: unknown, y: unknown, w: unknown, h: unknown) => {
    if (++pixelCalls > limits.maxPixelCalls) {
      vfail(
        `more than ${limits.maxPixelCalls} getImageData/putImageData calls`,
      );
    }
    const cv = canvas as ScopeCanvas;
    const r = pixelRect(x, y, w, h, cv.width * cv.height);
    return new Bytes(ctx.getImageData(...r).data);
  });
  g.__host_put = sync(
    (data: unknown, w: unknown, h: unknown, x: unknown, y: unknown) => {
      if (++pixelCalls > limits.maxPixelCalls) {
        vfail(
          `more than ${limits.maxPixelCalls} getImageData/putImageData calls`,
        );
      }
      const cv = canvas as ScopeCanvas;
      const [rx, ry, rw, rh] = pixelRect(x, y, w, h, cv.width * cv.height);
      if (
        !ArrayBuffer.isView(data) ||
        (data as Uint8Array).BYTES_PER_ELEMENT !== 1 ||
        (data as Uint8Array).length !== rw * rh * 4
      ) {
        vfail(
          "putImageData: data must be a Uint8ClampedArray of width*height*4",
        );
      }
      const id = ctx.createImageData(rw, rh);
      id.data.set(data as Uint8Array);
      ctx.putImageData(id, rx, ry);
    },
  );

  try {
    host.evaluate(api.prelude, "prelude.js");
    if (host.runScript) {
      host.runScript(js);
    } else {
      host.evaluate(js, "user.js");
    }

    // The optional size(input); too large for the limits, it is asked
    // again for a smaller photo (core/size), as on the server.
    const W = job.source.width;
    const H = job.source.height;
    let CW = W;
    let CH = H;
    let image: Dims = { width: W, height: H };
    const askSize = (d?: Dims) =>
      host.evaluate(api.size(d?.width, d?.height), "run.js");
    const sizeJson = askSize();
    if (sizeJson) {
      let s = parseSize(sizeJson);
      for (let i = 0; i < FIT_ROUNDS; i++) {
        const next = fitImage(s, image, { width: W, height: H }, limits);
        if (!next) {
          break;
        }
        image = next;
        s = parseSize(askSize(image));
      }
      if (!sizeFits(s, limits)) {
        throw sizeRejected(limits);
      }
      CW = s.width;
      CH = s.height;
    }
    let photo = job.source.image;
    if (image.width !== W || image.height !== H) {
      const small = host.createCanvas(image.width, image.height);
      const sctx = small.getContext("2d");
      sctx.imageSmoothingQuality = "high";
      sctx.drawImage(photo, 0, 0, image.width, image.height);
      photo = small;
    }

    canvas = host.createCanvas(CW, CH);
    const main = canvas.getContext("2d");
    ctx = job.nativeFilter
      ? main
      : withFilterFallback(
          main,
          host.createCanvas(CW, CH).getContext("2d"),
          () => {
            filterFallbackUsed = true;
          },
        );
    const images: Record<string, unknown> = {
      source: photo,
      canvas,
    };
    for (const [name, s] of Object.entries(job.stickers)) {
      images[`sticker:${name}`] = s.image;
    }
    // No settle: the page terminates the Worker when the time is up.
    replayer = makeReplayer(ctx, images, limits, {
      deadline: t0 + limits.timeoutMs,
    });

    host.evaluate(api.edit(CW, CH), "run.js");
    if (replayer.state.violation) {
      throw replayer.state.violation;
    }
    if (performance.now() - t0 > limits.timeoutMs) {
      throw new ScriptError(
        "TIMEOUT",
        `Script ran longer than ${limits.timeoutMs} ms`,
      );
    }
  } catch (e) {
    if (e instanceof ScriptError) {
      e.logs = logs;
      e.stats = stats();
      throw e;
    }
    const err = e as Error | undefined;
    const msg = String(err?.message);
    const extra = { logs, stats: stats(), ...(host.locate ?? locate)(e) };
    const v = replayer?.state.violation;
    if (v) {
      throw new ScriptError(v.code, v.message, extra);
    }
    if (/^Rejected:/.test(msg)) {
      throw new ScriptError("REJECTED", msg, extra);
    }
    if (
      err?.name === "RangeError" &&
      /allocation failed|Invalid typed array length|Array buffer|out of memory/i.test(
        msg,
      )
    ) {
      throw new ScriptError("MEMORY", "Memory limit exceeded", extra);
    }
    throw new ScriptError("SCRIPT_ERROR", msg, extra);
  }

  return { api: version, canvas, filterFallbackUsed, logs, stats: stats() };
};
