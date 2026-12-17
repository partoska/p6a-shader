// A frame cut from a strip of 35mm slide film on a lightbox: sprocket holes,
// orange edge print with frame numbers and the date, and slivers of the
// frames before and after it.
import { defineShader } from "@partoska/p6a-shader/v1";

const BAND = 0.17; // film above and below the photo, of its height
const SIDE = 0.07; // neighbouring frames shown, of its width
const GAP = 0.025; // film between frames, of its width
const FRAME = 24; // the frame number printed under this photo

const pad = (n: number) => String(n).padStart(2, "0");

export default defineShader({
  size({ image: { width, height } }) {
    return {
      width: Math.round(width * (1 + 2 * (SIDE + GAP))),
      height: Math.round(height * (1 + 2 * BAND)),
    };
  },

  edit(ctx, { image, meta }) {
    const { width: W, height: H } = ctx.canvas;
    const w = image.width;
    const h = image.height;
    const band = h * BAND;
    const gap = w * GAP;
    const x0 = (W - w) / 2;
    const corner = Math.min(w, h) * 0.012;

    // The film base: nearly black, a little warm.
    ctx.fillStyle = "#120c09";
    ctx.fillRect(0, 0, W, H);

    // Slide film: rich color, deep blacks.
    ctx.filter = "contrast(112%) saturate(118%) sepia(8%)";
    for (const dx of [-(w + gap), w + gap, 0]) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x0 + dx, band, w, h, corner);
      ctx.clip();
      ctx.drawImage(image, x0 + dx, band);
      if (dx !== 0) {
        // The neighbours are other shots: darker, and not the point.
        ctx.fillStyle = "rgba(10,6,4,0.55)";
        ctx.fillRect(x0 + dx, band, w, h);
      }
      ctx.restore();
    }
    ctx.filter = "none";

    // Sprocket holes, lit from behind by the lightbox.
    const holeH = band * 0.34;
    const holeW = holeH * 0.72;
    const pitch = holeW * 1.9;
    const holeY = [band * 0.4 - holeH / 2, H - band * 0.4 - holeH / 2];
    ctx.fillStyle = "#fff8ec";
    ctx.shadowColor = "rgba(255,240,210,0.9)";
    ctx.shadowBlur = holeH * 0.25;
    for (let x = (W % pitch) / 2; x + holeW <= W; x += pitch) {
      for (const y of holeY) {
        ctx.beginPath();
        ctx.roundRect(x, y, holeW, holeH, holeW * 0.2);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;

    // Edge print, as the film maker exposes it: orange and a little soft.
    const px = band * 0.17;
    ctx.font = `bold ${px}px monospace`;
    ctx.fillStyle = "#ff9f1c";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(255,140,20,0.6)";
    ctx.shadowBlur = px * 0.35;
    const top = band * 0.84;
    const bottom = H - band * 0.84;
    ctx.textAlign = "left";
    ctx.fillText("P6A 400 · SAFETY FILM", x0, top);
    const t = meta.taken;
    if (t) {
      ctx.textAlign = "right";
      ctx.fillText(
        `${pad(t.day)}.${pad(t.month)}.${t.year}  ${pad(t.hour)}:${pad(t.minute)}`,
        x0 + w,
        top,
      );
    }
    ctx.textAlign = "center";
    for (const [i, x] of [
      x0 - gap / 2,
      x0 + w / 2,
      x0 + w + gap / 2,
    ].entries()) {
      const n = FRAME + i - 1;
      ctx.fillText(i === 1 ? `▶ ${n}  ▶ ${n}A` : `${n}`, x, bottom);
    }
    ctx.shadowBlur = 0;

    // A little grain over everything.
    const d = ctx.getImageData(0, 0, W, H);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const n = (Math.random() - 0.5) * 14;
      p[i] += n;
      p[i + 1] += n;
      p[i + 2] += n;
    }
    ctx.putImageData(d, 0, 0);
  },
});
