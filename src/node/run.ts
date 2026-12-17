/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// runShaderDirect(): runs one untrusted script on one photo.
//
//   photo ──sharp (EXIF rotate, downscale, decode)──► source canvas
//   script ──strip types──► isolated-vm (no I/O, memory cap, timeout)
//          ──► recorded operations and pixel copies
//   host ──validate and replay (core/replay.ts)──► output canvas ──► encode
//
// The script never sees a file, a URL, a Buffer of the host or a Node API.
// Run it with `node --no-node-snapshot`: isolated-vm needs it.

import { performance } from "node:perf_hooks";
import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import ivm from "isolated-vm";
import sharp from "sharp";

import { getApi } from "../api";
import { compile } from "../core/compile";
import {
  type LogLine,
  locate,
  ScriptError,
  type Stats,
  Violation,
} from "../core/errors";
import { DEFAULT_LIMITS, fontFamilies, type Limits } from "../core/limits";
import type { Meta } from "../core/meta";
import { makeReplayer, pixelRect, type Replayer } from "../core/replay";
import {
  type Dims,
  FIT_ROUNDS,
  fitImage,
  parseSize,
  sizeFits,
  sizeRejected,
} from "../core/size";
import { type Assets, prepareAssets } from "./assets";
import { insertExif, rebuildExif } from "./exif";
import { extractMetadata } from "./metadata";

export type OutputFormat = "jpeg" | "png" | "webp";

export interface ShaderJob extends Assets {
  // The photo: JPEG, PNG, WebP, AVIF, TIFF... (no HEIC).
  image: Buffer;
  // The untrusted script, TypeScript or JavaScript; it names its script API
  // version in its import.
  code: string;
  // Seeds Math.random, so the same photo renders the same. Default: "".
  seed?: string;
  metadata?: {
    // Expose GPS to the script and keep it in the copied EXIF.
    includeLocation?: boolean;
    // Trusted fields from the caller, the script's `meta.extra`, e.g.
    // { event: "Summer party" }.
    extra?: Record<string, unknown> | null;
  };
  output?: {
    format?: OutputFormat;
    // 1-100, for JPEG and WebP. Default 90.
    quality?: number;
    // Copy the photo's EXIF into a JPEG output. Default true.
    exif?: boolean;
  };
  limits?: Partial<Limits>;
}

export interface ShaderResult {
  image: Buffer;
  // The script API version the script imports.
  api: number;
  mime: string;
  width: number;
  height: number;
  meta: Meta;
  logs: LogLine[];
  stats: Stats;
}

const decodeSource = async (input: Buffer, limits: Limits): Promise<Canvas> => {
  try {
    const { data, info } = await sharp(input, {
      limitInputPixels: limits.maxInputPixels,
    })
      .rotate()
      .resize({
        width: limits.maxDim,
        height: limits.maxDim,
        fit: "inside",
        withoutEnlargement: true,
      })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const canvas = createCanvas(info.width, info.height);
    const ctx = canvas.getContext("2d");
    const id = ctx.createImageData(info.width, info.height);
    id.data.set(data);
    ctx.putImageData(id, 0, 0);
    return canvas;
  } catch (e) {
    throw new ScriptError(
      "BAD_INPUT",
      `Could not decode image: ${(e as Error).message}`,
    );
  }
};

// The photo at a smaller size, for a size() fitted into the limits.
const shrink = (source: Canvas, { width, height }: Dims): Canvas => {
  const out = createCanvas(width, height);
  const ctx = out.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return out;
};

export const runShaderDirect = async (
  job: ShaderJob,
): Promise<ShaderResult> => {
  const { stickers, families } = await prepareAssets(job);
  const limits: Limits = { ...DEFAULT_LIMITS, ...job.limits };
  if (!job.limits?.allowedFonts) {
    limits.allowedFonts = families;
  }
  const t0 = performance.now();
  const logs: LogLine[] = [];
  let logChars = 0;
  let pixelCalls = 0;

  const { metadata = {}, output = {} } = job;
  const { api: version, js } = compile(job.code, limits.maxCodeBytes);
  const api = getApi(version);
  if (
    Buffer.byteLength(JSON.stringify(metadata.extra ?? {})) >
    limits.maxExtraBytes
  ) {
    throw new ScriptError("BAD_INPUT", "metadata.extra too large");
  }
  if (!Buffer.isBuffer(job.image)) {
    throw new ScriptError("BAD_INPUT", "image must be a Buffer");
  }

  const includeLocation = metadata.includeLocation === true;
  const [source, { meta, exif }] = await Promise.all([
    decodeSource(job.image, limits),
    extractMetadata(job.image, {
      includeLocation,
      extra: metadata.extra ?? null,
    }),
  ]);
  const W = source.width;
  const H = source.height;

  const stickerMeta: Record<string, { width: number; height: number }> = {};
  for (const [name, im] of Object.entries(stickers)) {
    stickerMeta[name] = { width: im.width, height: im.height };
  }

  const isolate = new ivm.Isolate({ memoryLimit: limits.memoryMB });
  let replayer: Replayer | null = null;
  let canvas: Canvas | null = null;
  let c2d: SKRSContext2D | null = null;
  let cpuNs: bigint | null = null;
  const cpu = (): bigint | null => {
    try {
      return isolate.isDisposed ? cpuNs : isolate.cpuTime;
    } catch {
      return cpuNs;
    }
  };
  const stats = (): Stats => {
    const c = cpu();
    return {
      totalMs: Math.round(performance.now() - t0),
      cpuMs: c == null ? null : Math.round(Number(c) / 1e6),
      ops: replayer ? replayer.state.ops : 0,
      hostDrawMs: replayer ? Math.round(replayer.state.hostMs) : 0,
      pixelCalls,
    };
  };
  const remaining = () =>
    Math.max(1, Math.round(limits.timeoutMs - (performance.now() - t0)));

  // A violation found outside the replayer (pixel calls, measureText) is
  // sticky too.
  const vfail = (message: string): never => {
    const v = new Violation(message);
    if (replayer) {
      replayer.state.violation ??= v;
    }
    throw v;
  };
  const tooMany = () =>
    vfail(`more than ${limits.maxPixelCalls} getImageData/putImageData calls`);

  try {
    const context = await isolate.createContext();
    const g = context.global;

    await g.set(
      "__META_JSON",
      JSON.stringify({
        width: W,
        height: H,
        metaJson: JSON.stringify(meta),
        stickers: stickerMeta,
        fonts: fontFamilies(limits.allowedFonts),
        seed: job.seed ?? "",
      }),
    );
    await g.set(
      "__host_flush",
      new ivm.Reference((json: unknown) => replayer?.replay(json)),
    );
    await g.set(
      "__host_log",
      new ivm.Reference((level: unknown, msg: unknown) => {
        if (
          logs.length >= limits.maxLogLines ||
          logChars >= limits.maxLogChars
        ) {
          return;
        }
        const text = String(msg).slice(0, 500);
        logChars += text.length;
        logs.push({ level: String(level).slice(0, 10), msg: text });
      }),
    );
    await g.set(
      "__host_measure",
      new ivm.Reference((t: unknown) => {
        if (typeof t !== "string" || t.length > limits.maxTextLength) {
          vfail("measureText: text too long");
        }
        const m = (c2d as SKRSContext2D).measureText(t as string);
        return {
          width: m.width,
          actualBoundingBoxAscent: m.actualBoundingBoxAscent,
          actualBoundingBoxDescent: m.actualBoundingBoxDescent,
          actualBoundingBoxLeft: m.actualBoundingBoxLeft,
          actualBoundingBoxRight: m.actualBoundingBoxRight,
        };
      }),
    );
    await g.set(
      "__host_get",
      new ivm.Reference((x: unknown, y: unknown, w: unknown, h: unknown) => {
        if (++pixelCalls > limits.maxPixelCalls) {
          tooMany();
        }
        const cv = canvas as Canvas;
        const r = pixelRect(x, y, w, h, cv.width * cv.height);
        return (c2d as SKRSContext2D).getImageData(...r).data;
      }),
    );
    await g.set(
      "__host_put",
      new ivm.Reference(
        (data: unknown, w: unknown, h: unknown, x: unknown, y: unknown) => {
          if (++pixelCalls > limits.maxPixelCalls) {
            tooMany();
          }
          const cv = canvas as Canvas;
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
          const ctx = c2d as SKRSContext2D;
          const id = ctx.createImageData(rw, rh);
          id.data.set(data as Uint8Array);
          ctx.putImageData(id, rx, ry);
        },
      ),
    );

    // Phase 1: prelude. Phase 2: the script's top level.
    await (
      await isolate.compileScript(api.prelude, { filename: "prelude.js" })
    ).run(context, { timeout: remaining() });
    let userScript: ivm.Script;
    try {
      userScript = await isolate.compileScript(js, { filename: "user.js" });
    } catch (e) {
      throw new ScriptError("INVALID_SCRIPT", (e as Error).message, locate(e));
    }
    await userScript.run(context, { timeout: remaining() });

    // Phase 3: the optional size(input) -> {width, height}. Too large for
    // the limits, it is asked again for a smaller photo (core/size).
    let CW = W;
    let CH = H;
    let image: Dims = { width: W, height: H };
    const askSize = async (d?: Dims) =>
      (await context.eval(api.size(d?.width, d?.height), {
        timeout: remaining(),
        copy: true,
      })) as string;
    const sizeJson = await askSize();
    if (sizeJson) {
      let s = parseSize(sizeJson);
      for (let i = 0; i < FIT_ROUNDS; i++) {
        const next = fitImage(s, image, { width: W, height: H }, limits);
        if (!next) {
          break;
        }
        image = next;
        s = parseSize(await askSize(image));
      }
      if (!sizeFits(s, limits)) {
        throw sizeRejected(limits);
      }
      CW = s.width;
      CH = s.height;
    }
    const photo =
      image.width === W && image.height === H ? source : shrink(source, image);

    canvas = createCanvas(CW, CH);
    c2d = canvas.getContext("2d");
    const images: Record<string, unknown> = { source: photo, canvas };
    for (const [name, im] of Object.entries(stickers)) {
      images[`sticker:${name}`] = im;
    }
    const ctx2d = c2d;
    replayer = makeReplayer(c2d, images, limits, {
      // A 1x1 read makes Skia rasterize what it has recorded.
      settle: () => ctx2d.getImageData(0, 0, 1, 1),
      deadline: t0 + limits.timeoutMs,
    });

    // Phase 4: edit().
    await context.eval(api.edit(CW, CH), {
      timeout: remaining(),
      filename: "run.js",
    });
    // Settles the last draws; throws the violation if there is one.
    replayer.finish();
  } catch (e) {
    if (e instanceof ScriptError) {
      e.logs = logs;
      e.stats = stats();
      throw e;
    }
    const msg = String((e as Error | undefined)?.message);
    const extra = { logs, stats: stats(), ...locate(e) };
    const v = replayer?.state.violation;
    if (v) {
      throw new ScriptError(v.code, v.message, extra);
    }
    if (/^Rejected:/.test(msg)) {
      throw new ScriptError("REJECTED", msg, extra);
    }
    if (
      isolate.isDisposed ||
      /memory limit|Array buffer allocation failed|Invalid typed array length/i.test(
        msg,
      )
    ) {
      throw new ScriptError(
        "MEMORY",
        `Memory limit exceeded (${limits.memoryMB} MB)`,
        extra,
      );
    }
    if (/timed out/i.test(msg)) {
      throw new ScriptError(
        "TIMEOUT",
        `Script ran longer than ${limits.timeoutMs} ms`,
        extra,
      );
    }
    throw new ScriptError("SCRIPT_ERROR", msg, extra);
  } finally {
    if (!isolate.isDisposed) {
      cpuNs = cpu();
      isolate.dispose();
    }
  }

  const out = canvas as Canvas;
  const format: OutputFormat = ["png", "jpeg", "webp"].includes(
    output.format as string,
  )
    ? (output.format as OutputFormat)
    : "png";
  const quality = Number.isFinite(output.quality)
    ? Math.min(100, Math.max(1, output.quality as number))
    : 90;
  let image: Buffer =
    format === "png"
      ? await out.encode("png")
      : format === "jpeg"
        ? await out.encode("jpeg", quality)
        : await out.encode("webp", quality);
  if (format === "jpeg" && output.exif !== false && exif) {
    const tiff = rebuildExif(exif, {
      width: out.width,
      height: out.height,
      gps: includeLocation,
    });
    if (tiff) {
      image = insertExif(image, tiff);
    }
  }
  return {
    image,
    api: version,
    mime: `image/${format}`,
    width: out.width,
    height: out.height,
    meta,
    logs,
    stats: stats(),
  };
};
