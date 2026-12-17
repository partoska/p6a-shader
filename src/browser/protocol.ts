/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The messages between the page and the browser Worker.

import type { ErrorCode, LogLine, Stats } from "../core/errors";
import type { Limits } from "../core/limits";
import type { Meta } from "../core/meta";

export interface WorkerFont {
  family: string;
  data: ArrayBuffer;
  // e.g. { style: "italic", weight: "700" }, to add a face to a family.
  descriptors?: FontFaceDescriptors;
}

export interface WorkerJob {
  image: Blob | ImageBitmap;
  code: string;
  seed: string;
  meta: Partial<Meta> | null;
  fonts: WorkerFont[];
  stickers: Record<string, Blob | ImageBitmap>;
  output: { format: "jpeg" | "png" | "webp"; quality: number };
  limits: Limits;
  forceFilterFallback: boolean;
}

export type WorkerReply =
  | {
      ok: true;
      blob: Blob;
      api: number;
      width: number;
      height: number;
      meta: Meta;
      logs: LogLine[];
      stats: Stats;
      warnings: string[];
    }
  | {
      ok: false;
      error: {
        code: ErrorCode;
        message: string;
        line: number | null;
        column: number | null;
        logs: LogLine[];
        stats: Stats | null;
      };
    };
