// A vintage print: sepia pixels, film grain, a rounded dark frame and a
// title at the bottom, where it does not cover faces.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image, fontNames }) {
    const w = image.width;
    const h = image.height;
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i];
      const g = p[i + 1];
      const b = p[i + 2];
      const n = (Math.random() - 0.5) * 18; // film grain
      p[i] = 0.393 * r + 0.769 * g + 0.189 * b + n;
      p[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b + n;
      p[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b + n;
    }
    ctx.putImageData(d, 0, 0);

    // The frame: the outer rectangle minus an inner rounded one (evenodd),
    // so the corners are filled too.
    const t = Math.round(Math.min(w, h) * 0.035);
    ctx.fillStyle = "#2b1d12";
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.roundRect(t, t, w - 2 * t, h - 2 * t, t * 1.5);
    ctx.fill("evenodd");

    const family = fontNames.includes("Lora") ? "Lora" : "serif";
    ctx.font = `italic ${w * 0.06}px ${family}`;
    ctx.fillStyle = "#fff8e7";
    ctx.shadowColor = "rgba(30,18,8,0.85)"; // light text stays readable on bright skies
    ctx.shadowBlur = w * 0.012;
    ctx.shadowOffsetY = w * 0.003;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("Memories", w / 2, h - t - w * 0.025);
  },
});
