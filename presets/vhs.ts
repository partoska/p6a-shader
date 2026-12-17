// A paused VHS tape: color bleeding sideways, tracking glitches, scanlines,
// a band of static and the camcorder's on-screen PLAY and timestamp.
import { defineShader } from "@partoska/p6a-shader/v1";

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

export default defineShader({
  edit(ctx, { image, meta }) {
    const w = image.width;
    const h = image.height;
    const s = Math.min(w, h);

    // Tape is soft and oversaturated.
    ctx.filter = `saturate(145%) contrast(108%) blur(${Math.max(0.5, s * 0.0012)}px)`;
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";

    const src = ctx.getImageData(0, 0, w, h).data;
    const out = ctx.createImageData(w, h);
    const p = out.data;

    // Rows that lost tracking: a horizontal shift, more at their top.
    const shift = new Float32Array(h);
    for (let k = 0; k < 5; k++) {
      const y0 = Math.floor(Math.random() * h);
      const len = Math.floor(s * (0.01 + Math.random() * 0.05));
      const amount =
        (Math.random() < 0.5 ? -1 : 1) * s * (0.02 + Math.random() * 0.05);
      for (let y = y0; y < Math.min(h, y0 + len); y++) {
        shift[y] += amount * (1 - (y - y0) / len);
      }
    }
    // A band of static near the bottom, as when the tape is paused.
    const noiseY = h * (0.78 + Math.random() * 0.1);
    const noiseH = s * 0.035;

    const bleed = Math.max(1, Math.round(s * 0.008));
    for (let y = 0; y < h; y++) {
      const dx = Math.round(shift[y] + Math.sin(y * 0.05) * s * 0.0008);
      const scan = y % 3 === 0 ? 0.82 : 1;
      const inNoise = Math.abs(y - noiseY) < noiseH;
      for (let x = 0; x < w; x++) {
        const at = (xx: number) =>
          4 * (y * w + Math.min(w - 1, Math.max(0, xx)));
        const i = 4 * (y * w + x);
        // Red runs right, blue runs left: the chroma never lines up on tape.
        let r = src[at(x - dx - bleed)];
        let g = src[at(x - dx) + 1];
        let b = src[at(x - dx + bleed) + 2];
        if (inNoise && Math.random() < 0.55) {
          const v = 120 + Math.random() * 135;
          r = g = b = v;
        }
        p[i] = r * scan;
        p[i + 1] = g * scan;
        p[i + 2] = b * scan;
        p[i + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);

    // The on-screen display, in the camcorder's blocky white letters with
    // a cheap chroma fringe.
    const px = s * 0.06;
    ctx.font = `bold ${px}px monospace`;
    ctx.textBaseline = "top";
    const osd = (
      text: string,
      x: number,
      y: number,
      align: "left" | "right",
    ) => {
      ctx.textAlign = align;
      ctx.fillStyle = "rgba(255,0,80,0.7)";
      ctx.fillText(text, x - px * 0.05, y);
      ctx.fillStyle = "rgba(0,220,255,0.7)";
      ctx.fillText(text, x + px * 0.05, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x, y);
    };
    const m = px * 0.8;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = px * 0.2;
    osd("PLAY ▶", m, m, "left");
    osd("SP", w - m, m, "right");
    const t = meta.taken;
    if (t) {
      const hour12 = t.hour % 12 || 12;
      osd(
        `${t.hour < 12 ? "AM" : "PM"} ${hour12}:${String(t.minute).padStart(2, "0")}`,
        m,
        h - m - px * 2.3,
        "left",
      );
      osd(`${MONTHS[t.month - 1]}. ${t.day} ${t.year}`, m, h - m - px, "left");
    }
    ctx.shadowBlur = 0;
  },
});
