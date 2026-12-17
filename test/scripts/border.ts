// A white border drawn inside the photo.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image }) {
    const t = Math.round(Math.min(image.width, image.height) * 0.04);
    ctx.drawImage(image, 0, 0);
    ctx.lineWidth = t;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(t / 2, t / 2, image.width - t, image.height - t);
  },
});
