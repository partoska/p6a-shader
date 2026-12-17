/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// renderShader() in the browser, for previews: the same script API, prelude
// and validation as the server, drawn by the browser's canvas in a Worker
// that is terminated when the job ends or runs out of time.
//
// Isolation: call it from a sandboxed iframe (sandbox="allow-scripts", no
// allow-same-origin) whose CSP allows 'unsafe-eval', blob: workers and
// nothing on the network. See README.

import workerSource from "../../dist/worker.js?source";
import { type LogLine, ScriptError, type Stats } from "../core/errors.js";
import { DEFAULT_LIMITS, type Limits } from "../core/limits.js";
import type { Meta } from "../core/meta.js";
import type { WorkerFont, WorkerJob, WorkerReply } from "./protocol";

export { LATEST_API, SUPPORTED_APIS } from "../api/index.js";
export { type CheckResult, check } from "../core/check.js";
export {
  type ErrorCode,
  type LogLine,
  ScriptError,
  type Stats,
} from "../core/errors.js";
export { DEFAULT_LIMITS, type Limits } from "../core/limits.js";
export type { Meta } from "../core/meta.js";

// Previews are small: they need to be fast, not sharp.
export const PREVIEW_MAX_DIM = 1024;

export interface BrowserFont {
  family: string;
  data: ArrayBuffer | Blob;
  descriptors?: FontFaceDescriptors;
}

export interface BrowserJob {
  // The photo, already oriented or with EXIF orientation.
  image: Blob | ImageBitmap;
  // The script; it names its script API version in its import.
  code: string;
  seed?: string;
  // The photo's metadata as the script should see it; the browser does not
  // read EXIF. Missing sections are null.
  meta?: Partial<Meta> | null;
  fonts?: BrowserFont[];
  stickers?: Record<string, Blob | ImageBitmap>;
  output?: { format?: "jpeg" | "png" | "webp"; quality?: number };
  // Defaults: DEFAULT_LIMITS with maxDim PREVIEW_MAX_DIM.
  limits?: Partial<Limits>;
  // Draw ctx.filter in JavaScript even where the canvas can (for testing).
  forceFilterFallback?: boolean;
}

export interface BrowserResult {
  blob: Blob;
  // The script API version the script imports.
  api: number;
  width: number;
  height: number;
  meta: Meta;
  logs: LogLine[];
  stats: Stats;
  // Where the preview may differ from the server's rendering.
  warnings: string[];
}

let workerUrl: string | null = null;

const startWorker = (): Worker => {
  workerUrl ??= URL.createObjectURL(
    new Blob([workerSource], { type: "text/javascript" }),
  );
  return new Worker(workerUrl);
};

export const renderShader = async (job: BrowserJob): Promise<BrowserResult> => {
  const limits: Limits = {
    ...DEFAULT_LIMITS,
    maxDim: PREVIEW_MAX_DIM,
    ...job.limits,
  };
  const fonts: WorkerFont[] = await Promise.all(
    (job.fonts ?? []).map(async (f) => ({
      family: f.family,
      data: f.data instanceof Blob ? await f.data.arrayBuffer() : f.data,
      descriptors: f.descriptors,
    })),
  );
  const format = job.output?.format ?? "jpeg";
  const message: WorkerJob = {
    image: job.image,
    code: job.code,
    seed: job.seed ?? "",
    meta: job.meta ?? null,
    fonts,
    stickers: job.stickers ?? {},
    output: {
      format: ["jpeg", "png", "webp"].includes(format) ? format : "jpeg",
      quality: Math.min(100, Math.max(1, job.output?.quality ?? 90)),
    },
    limits: { ...limits, allowedFonts: [...limits.allowedFonts] },
    forceFilterFallback: job.forceFilterFallback === true,
  };

  const worker = startWorker();
  return new Promise<BrowserResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.terminate();
      reject(
        new ScriptError(
          "TIMEOUT",
          `Script ran longer than ${limits.timeoutMs} ms`,
        ),
      );
    }, limits.timeoutMs);
    const done = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      done();
      const reply = event.data;
      if (reply.ok) {
        const { ok: _, ...result } = reply;
        resolve(result);
      } else {
        const { code, message: text, line, column, logs, stats } = reply.error;
        reject(
          new ScriptError(code, text, {
            line: line ?? undefined,
            column: column ?? undefined,
            logs,
            stats: stats ?? undefined,
          }),
        );
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      done();
      event.preventDefault();
      reject(
        new ScriptError(
          "SCRIPT_ERROR",
          event.message || "The preview worker failed",
        ),
      );
    };
    worker.postMessage(message);
  });
};
