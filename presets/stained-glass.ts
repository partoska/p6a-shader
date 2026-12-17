// The photo as a stained-glass window: Voronoi panes of averaged color, lit
// from behind, held by dark lead came.
import { defineShader } from "@partoska/p6a-shader/v1";

const PANES = 58; // panes across the short side

export default defineShader({
  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    const g = Math.min(w, h) / PANES; // grid cell, one seed in each
    const gw = Math.ceil(w / g);
    const gh = Math.ceil(h / g);
    const sx = new Float32Array(gw * gh);
    const sy = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        sx[j * gw + i] = (i + 0.1 + Math.random() * 0.8) * g;
        sy[j * gw + i] = (j + 0.1 + Math.random() * 0.8) * g;
      }
    }

    ctx.filter = "saturate(160%) contrast(110%)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";
    const d = ctx.getImageData(0, 0, w, h);
    const p = d.data;

    // Pass 1: the nearest seed of every pixel (a 3x3 neighbourhood of grid
    // cells is enough), and how close the second nearest is: the lead goes
    // where they tie.
    // Small types, so that a 48 MP photo fits in memory: the pane index, and
    // the distance to the seam in 1/64 px (far past where it still matters).
    const owner =
      gw * gh <= 0xffff ? new Uint16Array(w * h) : new Int32Array(w * h);
    const edge = new Uint16Array(w * h);
    const sum = new Float64Array(gw * gh * 4);
    for (let y = 0; y < h; y++) {
      const cj = Math.floor(y / g);
      for (let x = 0; x < w; x++) {
        const ci = Math.floor(x / g);
        let best = -1;
        let d1 = Infinity;
        let d2 = Infinity;
        for (let j = Math.max(0, cj - 1); j <= Math.min(gh - 1, cj + 1); j++) {
          for (
            let i = Math.max(0, ci - 1);
            i <= Math.min(gw - 1, ci + 1);
            i++
          ) {
            const k = j * gw + i;
            const dd = (x - sx[k]) ** 2 + (y - sy[k]) ** 2;
            if (dd < d1) {
              d2 = d1;
              d1 = dd;
              best = k;
            } else if (dd < d2) {
              d2 = dd;
            }
          }
        }
        const at = y * w + x;
        owner[at] = best;
        edge[at] = Math.min(
          0xffff,
          Math.round((Math.sqrt(d2) - Math.sqrt(d1)) * 64),
        );
        const q = 4 * at;
        sum[best * 4] += p[q];
        sum[best * 4 + 1] += p[q + 1];
        sum[best * 4 + 2] += p[q + 2];
        sum[best * 4 + 3] += 1;
      }
    }

    // Pass 2: each pane its mean color, brighter in its middle as if lit
    // from behind, with a little hammered-glass texture; lead on the seams.
    const lead = Math.max(1.2, g * 0.075);
    for (let at = 0; at < owner.length; at++) {
      const k = owner[at];
      const n = sum[k * 4 + 3];
      const q = 4 * at;
      const e = edge[at] / 64;
      if (e < lead) {
        // Dark came with a soft highlight along its middle.
        const shine = 1 - e / lead;
        const v = 18 + 34 * shine * shine;
        p[q] = v;
        p[q + 1] = v * 0.9;
        p[q + 2] = v * 0.8;
        continue;
      }
      const glow = 0.82 + 0.3 * Math.min(1, (e - lead) / (g * 0.45));
      const texture = 1 + (Math.random() - 0.5) * 0.08;
      for (let c = 0; c < 3; c++) {
        p[q + c] = (sum[k * 4 + c] / n) * glow * texture;
      }
    }
    ctx.putImageData(d, 0, 0);
  },
});
