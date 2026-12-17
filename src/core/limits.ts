/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface Limits {
  // Decode guard against decompression bombs.
  maxInputPixels: number;
  // Longest side of the source after downscaling.
  maxDim: number;
  // Longest side and area of the output canvas (size() may enlarge it).
  maxOutputDim: number;
  maxOutputPixels: number;
  // Isolate heap cap; a 48 MP RGBA copy is ~195 MB. Server only.
  memoryMB: number;
  // Wall time for the script, all phases, decoding included.
  timeoutMs: number;
  // Time the host may spend drawing what the script recorded.
  hostBudgetMs: number;
  maxOps: number;
  // Segments in one path (arcs and curves count 2, ellipses 3). Filling or
  // stroking a self-crossing path costs about the square of this.
  maxPathSegments: number;
  maxPixelCalls: number;
  maxTextLength: number;
  // Largest ctx.font size in px. A text call costs about the area its glyphs
  // and their shadow cover: 500 "█" with shadowBlur 100 across a 64 MP
  // canvas take ~0.18 s per call at 700px, ~0.23 s at 1000px and ~0.33 s at
  // 1500px (Apple silicon; ~0.02 s without the shadow). A transform can still
  // enlarge glyphs past this; the time limit stops that.
  maxFontPx: number;
  maxCodeBytes: number;
  // Size of the JSON the caller passes in as `meta.extra`.
  maxExtraBytes: number;
  maxLogLines: number;
  maxLogChars: number;
  // Font families the script may use besides sans-serif, serif and
  // monospace. When omitted, Node uses the job or registered fonts.
  allowedFonts: readonly string[];
}

export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  maxInputPixels: 120_000_000,
  maxDim: 8192,
  maxOutputDim: 8192,
  maxOutputPixels: 64_000_000,
  memoryMB: 512,
  timeoutMs: 15_000,
  hostBudgetMs: 15_000,
  maxOps: 20_000,
  maxPathSegments: 1000,
  maxPixelCalls: 50,
  maxTextLength: 500,
  maxFontPx: 1000,
  maxCodeBytes: 65_536,
  maxExtraBytes: 10_000,
  maxLogLines: 100,
  maxLogChars: 20_000,
  allowedFonts: Object.freeze([]) as readonly string[],
});

export const GENERIC_FONTS: readonly string[] = [
  "sans-serif",
  "serif",
  "monospace",
];

// The families a script may name in ctx.font, as its input's fontNames
// lists them: the caller's, then the generic ones, each once.
export const fontFamilies = (allowed: readonly string[]): string[] => {
  const seen = new Set<string>();
  return [...allowed, ...GENERIC_FONTS].filter((f) => {
    const k = f.toLowerCase();
    if (seen.has(k)) {
      return false;
    }
    seen.add(k);
    return true;
  });
};

// A family name the caller may register: letters, digits, spaces, dashes and
// underscores, so it never needs quoting in a CSS font string.
export const isFontFamily = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/.test(name);

export const isStickerName = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(name);
