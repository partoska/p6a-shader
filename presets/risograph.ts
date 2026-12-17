// A two-ink risograph print: fluorescent pink and blue halftones at their
// own screen angles, slightly out of register, on warm uncoated paper.
import { defineShader } from "@partoska/p6a-shader/v1";

const PAPER = [246, 240, 228];
const INKS = [
  { rgb: [0, 120, 191], angle: 15, from: 0 }, // blue takes the reds' absence
  { rgb: [255, 72, 176], angle: 75, from: 1 }, // pink takes the greens'
];

export default defineShader({
  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    const s = Math.min(w, h);
    ctx.filter = "contrast(118%)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";
    const d = ctx.getImageData(0, 0, w, h);
    const p = d.data;

    // How much of each ink a pixel wants (0..255), before any pixel is
    // overwritten. Bytes, not floats: a 48 MP photo has to fit in memory.
    const density = INKS.map(({ from }) => {
      const a = new Uint8ClampedArray(w * h);
      for (let i = 0, j = 0; j < a.length; i += 4, j++) {
        const v = p[i + from] / 255;
        a[j] = 255 * ((1 - v) * 1.15 - 0.04);
      }
      return a;
    });

    const cell = Math.max(4, s / 110); // halftone screen pitch
    const off = Math.round(s * 0.006); // misregistration
    const screens = INKS.map(({ angle }) => {
      const r = (angle * Math.PI) / 180;
      return [Math.cos(r), Math.sin(r)];
    });
    const k = (2 * Math.PI) / cell;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x);
        const grain = 1 - Math.random() * 0.05;
        let r = PAPER[0] * grain;
        let g = PAPER[1] * grain;
        let b = PAPER[2] * grain;
        for (let n = 0; n < INKS.length; n++) {
          // The second drum is a little off.
          const sx = Math.min(w - 1, Math.max(0, x + n * off));
          const sy = Math.min(h - 1, Math.max(0, y - n * off));
          const want = density[n][sy * w + sx] / 255;
          const [c, si] = screens[n];
          const u = x * c - y * si;
          const v = x * si + y * c;
          const dot = (Math.cos(u * k) * Math.cos(v * k) + 1) / 2; // 1 at dot centers
          // Soft-edged dot that grows with the density.
          const cover = Math.min(1, Math.max(0, (dot - (1 - want)) * 6 + 0.5));
          const ink = INKS[n].rgb;
          // Inks multiply, so pink over blue makes purple.
          r *= 1 - cover * 0.92 * (1 - ink[0] / 255);
          g *= 1 - cover * 0.92 * (1 - ink[1] / 255);
          b *= 1 - cover * 0.92 * (1 - ink[2] / 255);
        }
        p[i] = r;
        p[i + 1] = g;
        p[i + 2] = b;
      }
    }
    ctx.putImageData(d, 0, 0);
  },
});
