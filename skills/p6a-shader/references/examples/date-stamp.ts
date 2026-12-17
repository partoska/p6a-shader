// A film-camera date stamp ('26 06 14) in glowing orange, bottom right.
// Uses the date the photo was taken; prints nothing if it has none.
import { defineShader } from "@partoska/p6a-shader/v1";

const pad = (n: number) => String(n).padStart(2, "0");

export default defineShader({
  edit(ctx, { image, meta }) {
    ctx.drawImage(image, 0, 0);
    const t = meta.taken;
    if (!t) {
      console.log("no capture date in metadata");
      return;
    }
    const text = `'${pad(t.year % 100)} ${pad(t.month)} ${pad(t.day)}`;
    const size = Math.round(Math.min(image.width, image.height) * 0.055);
    ctx.font = `bold ${size}px monospace`;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = "#ff9a2e";
    ctx.shadowColor = "#ff7a00";
    ctx.shadowBlur = size * 0.4;
    ctx.globalAlpha = 0.9;
    const x = image.width - size * 1.2;
    const y = image.height - size * 0.9;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.fillText(text, x, y); // a second pass keeps the digits crisp
  },
});
