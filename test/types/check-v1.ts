/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What types/v1.d.ts must refuse (npm run typecheck). The scripts in
// presets/ and test/scripts/ are what it must accept.

import {
  defineShader,
  type ShaderContext,
  type ShaderInput,
} from "@partoska/p6a-shader/v1";

// Annotated parameters work as well as inferred ones.
const draw = (ctx: ShaderContext, { image, meta }: ShaderInput) => {
  ctx.drawImage(image, 0, 0);
  const speed: number | null = meta.gps?.speedKmh ?? null;
  console.log(speed, meta.extra.event);
};

defineShader({ edit: draw });

defineShader({
  edit(ctx, { image, meta, sticker, fontNames }) {
    const d = ctx.getImageData(0, 0, image.width, image.height);
    d.data[0] = 255;
    ctx.putImageData(d, 0, 0);
    ctx.drawImage(sticker("heart"), 0, 0, 10, 10);
    ctx.drawImage(ctx.canvas, 0, 0);

    ctx.font = `${image.width * 0.05}px ${fontNames.includes("Lora") ? "Lora" : "serif"}`;
    // @ts-expect-error: fontNames is read-only.
    fontNames.push("Comic Sans MS");

    // @ts-expect-error: patterns are not supported.
    ctx.createPattern(image, "repeat");
    // @ts-expect-error: only the 3-argument putImageData.
    ctx.putImageData(d, 0, 0, 0, 0, 1, 1);
    // @ts-expect-error: not a composite operation.
    ctx.globalCompositeOperation = "plus-darker";
    // @ts-expect-error: meta is read-only.
    meta.extra = {};
    // @ts-expect-error: taken can be null.
    console.log(meta.taken.year);
  },
});

// @ts-expect-error: edit is required.
defineShader({ size: ({ image }) => image });

defineShader({
  // @ts-expect-error: size returns { width, height }.
  size: () => 100,
  edit() {},
});

defineShader({
  edit() {},
  // @ts-expect-error: only edit and size.
  params: { color: "red" },
});

// @ts-expect-error: there are no globals for the photo in API v1.
console.log(img, meta);
