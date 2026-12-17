// The photo as 8-bit pixel art: chunky pixels, a 17-color palette and
// ordered (Bayer) dithering, the way old consoles faked more colors.
import { defineShader } from "@partoska/p6a-shader/v1";

const PIXELS = 96; // art pixels across the short side

const PALETTE = [
  "140c1c",
  "3a1f3d",
  "5b2a5e",
  "8f3f71",
  "d4507a",
  "f2877a",
  "f9c79f",
  "fff4e0",
  "2a3a5c",
  "3f6b8c",
  "6fb3c7",
  "2f5233",
  "5e8c3a",
  "7a4a2a",
  "c08552",
  "8b8295",
  "cfc6c9",
].map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export default defineShader({
  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    const cell = Math.max(2, Math.round(Math.min(w, h) / PIXELS));

    ctx.filter = "saturate(135%) contrast(112%)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";
    const d = ctx.getImageData(0, 0, w, h);
    const p = d.data;

    for (let by = 0; by < h; by += cell) {
      for (let bx = 0; bx < w; bx += cell) {
        // The block's average color.
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let y = by; y < Math.min(h, by + cell); y++) {
          for (let x = bx; x < Math.min(w, bx + cell); x++) {
            const i = 4 * (y * w + x);
            r += p[i];
            g += p[i + 1];
            b += p[i + 2];
            n++;
          }
        }
        // Nudge it by the Bayer threshold, then take the nearest ink.
        const t =
          (BAYER[((by / cell) % 4) * 4 + ((bx / cell) % 4)] / 16 - 0.5) * 26;
        r = r / n + t;
        g = g / n + t;
        b = b / n + t;
        let best = PALETTE[0];
        let bestD = Infinity;
        for (const c of PALETTE) {
          // Weighted distance: the eye is most sensitive to green.
          const dd =
            0.3 * (r - c[0]) ** 2 +
            0.59 * (g - c[1]) ** 2 +
            0.11 * (b - c[2]) ** 2;
          if (dd < bestD) {
            bestD = dd;
            best = c;
          }
        }
        for (let y = by; y < Math.min(h, by + cell); y++) {
          for (let x = bx; x < Math.min(w, bx + cell); x++) {
            const i = 4 * (y * w + x);
            p[i] = best[0];
            p[i + 1] = best[1];
            p[i + 2] = best[2];
          }
        }
      }
    }
    ctx.putImageData(d, 0, 0);
  },
});
