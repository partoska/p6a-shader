/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Every example on a 48 MP photo (8064x6048, both ways up) with the default
// limits and no fonts registered: what the README promises ("the same script
// runs on a 1024 px preview and on a 48 MP original"). Slow (a few
// minutes), so it is its own command: npm run test:large.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, test } from "node:test";
import sharp from "sharp";

import shader from "../../dist/index.js";
import * as fx from "../fixtures.mts";

const { runShader, loadStickers } = shader;

let stickers: Record<string, unknown>;
const photos: Record<string, Buffer> = {};

before(async () => {
  stickers = await loadStickers({ heart: fx.heart() });
  // Noise, so that the JPEG is as heavy to decode as a real photo, and the
  // fixtures' EXIF, so that the date and GPS drawing runs too.
  const noise = { type: "gaussian" as const, mean: 128, sigma: 40 };
  for (const [name, width, height] of [
    ["landscape", 8064, 6048],
    ["portrait", 6048, 8064],
  ] as const) {
    photos[name] = await sharp({
      create: { width, height, channels: 3, noise },
    })
      .withExif(fx.EXIF)
      .jpeg()
      .toBuffer();
  }
});

for (const orientation of ["landscape", "portrait"]) {
  describe(`48 MP ${orientation}`, () => {
    for (const [file, path] of fx.allScripts()) {
      test(file, async () => {
        const code = readFileSync(path, "utf8");
        const r = await runShader({
          image: photos[orientation],
          code,
          seed: "large",
          stickers,
          output: { format: "jpeg" },
          metadata: { includeLocation: true, extra: { event: "Wedding" } },
          limits: { allowedFonts: [] },
        });
        assert.ok(r.width >= 1 && r.height >= 1);
      });
    }
  });
}
