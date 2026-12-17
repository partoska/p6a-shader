// Sobel edge detection, inverted: a pencil-sketch look.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    ctx.drawImage(image, 0, 0);
    const src = ctx.getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
      lum[j] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    }
    const out = ctx.createImageData(w, h);
    const o = out.data;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        const gx =
          -lum[k - w - 1] -
          2 * lum[k - 1] -
          lum[k + w - 1] +
          lum[k - w + 1] +
          2 * lum[k + 1] +
          lum[k + w + 1];
        const gy =
          -lum[k - w - 1] -
          2 * lum[k - w] -
          lum[k - w + 1] +
          lum[k + w - 1] +
          2 * lum[k + w] +
          lum[k + w + 1];
        const m = 255 - Math.min(255, Math.hypot(gx, gy));
        o[k * 4] = o[k * 4 + 1] = o[k * 4 + 2] = m;
        o[k * 4 + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  },
});
