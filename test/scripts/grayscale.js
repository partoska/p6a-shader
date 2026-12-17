// Per-pixel grayscale (luma), in plain JavaScript: the
// getImageData/putImageData pattern.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image }) {
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, image.width, image.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      p[i] = p[i + 1] = p[i + 2] = y;
    }
    ctx.putImageData(d, 0, 0);
  },
});
