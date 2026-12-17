/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The output size a script's size() asks for, and fitting it into the output
// limits. Scripts size their output relative to the photo (a frame around
// it), so when size() asks for more than the limits allow, the runner
// shrinks the photo the script sees and asks again, up to FIT_ROUNDS times.
// Both runners use this, so they agree on every size.

import { ScriptError } from "./errors";
import type { Limits } from "./limits";

export interface Dims {
  width: number;
  height: number;
}

// How far the photo may be shrunk to fit: a size() more than this many times
// over the limits is not a frame around the photo, and is rejected.
export const MIN_FIT_SCALE = 0.25;
export const FIT_ROUNDS = 3;

// size()'s JSON, as the sandbox returned it (untrusted). Invalid values
// become NaN, which fits nothing.
export const parseSize = (json: unknown): Dims => {
  let s: { width?: unknown; height?: unknown } | null = null;
  try {
    s = JSON.parse(String(json));
  } catch {
    s = null;
  }
  return {
    width: Math.round(Number(s?.width)),
    height: Math.round(Number(s?.height)),
  };
};

export const sizeFits = (s: Dims, limits: Limits): boolean =>
  s.width >= 1 &&
  s.height >= 1 &&
  Math.max(s.width, s.height) <= limits.maxOutputDim &&
  s.width * s.height <= limits.maxOutputPixels;

// The smaller photo to ask size() again with, or null: when `s` already
// fits, is not a size at all, or would need the photo shrunk below
// MIN_FIT_SCALE of `original`.
export const fitImage = (
  s: Dims,
  image: Dims,
  original: Dims,
  limits: Limits,
): Dims | null => {
  if (!(s.width >= 1 && s.height >= 1) || sizeFits(s, limits)) {
    return null;
  }
  const k = Math.min(
    limits.maxOutputDim / Math.max(s.width, s.height),
    Math.sqrt(limits.maxOutputPixels / (s.width * s.height)),
  );
  const width = Math.floor(image.width * k);
  const height = Math.floor(image.height * k);
  if (
    width < 1 ||
    height < 1 ||
    width < original.width * MIN_FIT_SCALE ||
    height < original.height * MIN_FIT_SCALE
  ) {
    return null;
  }
  return { width, height };
};

export const sizeRejected = (limits: Limits): ScriptError =>
  new ScriptError(
    "REJECTED",
    `Rejected: size() must return {width, height}, each 1..${limits.maxOutputDim} ` +
      `and at most ${limits.maxOutputPixels / 1e6} MP (a larger frame is fitted by ` +
      `shrinking the photo, to at least ${MIN_FIT_SCALE * 100}% of its size)`,
  );
