// The app's first sticker, top right, tilted, keeping its aspect ratio.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image, sticker, stickerNames }) {
    ctx.drawImage(image, 0, 0);
    const s = sticker(stickerNames[0]);
    const w = image.width * 0.2;
    const h = w * (s.height / s.width);
    ctx.save();
    ctx.translate(image.width * 0.85, image.height * 0.18);
    ctx.rotate((12 * Math.PI) / 180);
    ctx.drawImage(s, -w / 2, -h / 2, w, h);
    ctx.restore();
  },
});
