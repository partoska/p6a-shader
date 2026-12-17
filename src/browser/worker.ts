/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The browser Worker: one job, then the page terminates it. It decodes the
// photo, loads fonts and stickers, takes away what a script has no use for
// (network, storage, messaging) and runs the script with runInScope().

/// <reference lib="webworker" />

import { locate, ScriptError } from "../core/errors";
import { isFontFamily, isStickerName } from "../core/limits";
import { normalizeMeta } from "../core/meta";
import { supportsFilter } from "./filter";
import type { WorkerJob, WorkerReply } from "./protocol";
import { type Drawable, runInScope } from "./scope";

declare const self: DedicatedWorkerGlobalScope;

const post = self.postMessage.bind(self);
// Kept for the runner before takeAway() removes it from the script's reach.
const loadScript = self.importScripts.bind(self);

// The user's script, run from a blob: URL rather than eval, so the stack
// traces of every engine name its file and lines: JavaScriptCore ignores
// //# sourceURL in eval.
let scriptUrl: string | null = null;
const runScript = (code: string): void => {
  scriptUrl = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  try {
    loadScript(scriptUrl);
  } finally {
    URL.revokeObjectURL(scriptUrl);
  }
};

// What a script must not reach. The real isolation is the sandboxed iframe
// around the Worker; this keeps a script from even trying.
const TAKEN = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "WebTransport",
  "EventSource",
  "importScripts",
  "indexedDB",
  "caches",
  "BroadcastChannel",
  "Worker",
  "SharedWorker",
  "postMessage",
  "close",
  "navigator",
  "location",
];

const takeAway = (): void => {
  for (const key of TAKEN) {
    try {
      Object.defineProperty(self, key, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      // Not every name exists in every browser.
    }
  }
};

const createCanvas = (w: number, h: number) => new OffscreenCanvas(w, h);

const decode = async (
  image: Blob | ImageBitmap,
  maxDim: number,
): Promise<{
  source: Drawable;
  original: { width: number; height: number };
}> => {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image, { imageOrientation: "from-image" });
  } catch (e) {
    throw new ScriptError(
      "BAD_INPUT",
      `Could not decode image: ${(e as Error).message}`,
    );
  }
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  const original = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return { source: { image: canvas, width, height }, original };
};

const run = async (job: WorkerJob): Promise<WorkerReply> => {
  const warnings: string[] = [];
  const { source, original } = await decode(job.image, job.limits.maxDim);

  const families: string[] = [];
  for (const font of job.fonts) {
    if (!isFontFamily(font.family)) {
      throw new ScriptError(
        "BAD_INPUT",
        `Invalid font family "${font.family}"`,
      );
    }
    families.push(font.family);
    const fonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
    if (!fonts) {
      warnings.push(
        `This browser cannot load fonts in a Worker; "${font.family}" falls back to a system font`,
      );
      continue;
    }
    try {
      const face = new FontFace(font.family, font.data, font.descriptors);
      await face.load();
      fonts.add(face);
    } catch (e) {
      throw new ScriptError(
        "BAD_INPUT",
        `Could not load font "${font.family}": ${(e as Error).message}`,
      );
    }
  }

  const stickers: Record<string, Drawable> = {};
  for (const [name, data] of Object.entries(job.stickers)) {
    if (!isStickerName(name)) {
      throw new ScriptError("BAD_INPUT", `Invalid sticker name "${name}"`);
    }
    try {
      const bitmap = await createImageBitmap(data);
      stickers[name] = {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
      };
    } catch (e) {
      throw new ScriptError(
        "BAD_INPUT",
        `Could not decode sticker "${name}": ${(e as Error).message}`,
      );
    }
  }

  const meta = normalizeMeta(job.meta, original.width, original.height);
  const nativeFilter = !job.forceFilterFallback && supportsFilter(createCanvas);

  takeAway();
  const result = runInScope(
    {
      global: self as unknown as Record<string, unknown>,
      // Indirect eval runs in the global scope, like a classic script.
      evaluate: (code, filename) =>
        // biome-ignore lint/security/noGlobalEval: this is the script runner.
        // biome-ignore lint/complexity/noCommaOperator: (0, eval) is indirect.
        (0, eval)(`${code}\n//# sourceURL=${filename}`),
      createCanvas,
      runScript,
      locate: (err) => (scriptUrl ? locate(err, scriptUrl) : {}),
    },
    {
      code: job.code,
      seed: job.seed,
      source,
      stickers,
      meta,
      limits: {
        ...job.limits,
        allowedFonts: job.limits.allowedFonts.length
          ? job.limits.allowedFonts
          : families,
      },
      nativeFilter,
    },
  );

  if (result.filterFallbackUsed) {
    warnings.push(
      "ctx.filter is drawn by p6a-shader, not the browser: slower, and slightly different",
    );
  }

  const canvas = result.canvas as unknown as OffscreenCanvas;
  const blob = await canvas.convertToBlob({
    type: `image/${job.output.format}`,
    quality: job.output.quality / 100,
  });
  return {
    ok: true,
    blob,
    api: result.api,
    width: canvas.width,
    height: canvas.height,
    meta,
    logs: result.logs,
    stats: result.stats,
    warnings,
  };
};

self.onmessage = (event: MessageEvent<WorkerJob>) => {
  self.onmessage = null;
  run(event.data).then(
    (reply) => post(reply),
    (e) => {
      const err =
        e instanceof ScriptError
          ? e
          : new ScriptError("SCRIPT_ERROR", String((e as Error)?.message ?? e));
      post({ ok: false, error: { ...err.toJSON(), stats: err.stats ?? null } });
    },
  );
};
