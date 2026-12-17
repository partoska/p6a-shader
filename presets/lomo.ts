// A lomo look: punchy saturated colors, cross-processed curves (cool lifted
// shadows, warm highlights), soft edges, a heavy vignette, a warm light leak
// and film grain.
import { defineShader } from "@partoska/p6a-shader/v1";

const STRENGTH = 1; // 0..1, how strongly the color curves apply
const VIGNETTE = 0.8; // 0..1, corner darkness
const SOFT_EDGES = 0.5; // 0..1, blur towards the corners
const LEAK: "none" | "warm" | "red" | "magenta" = "warm";
const GRAIN = 0.3; // 0..1

const LEAK_COLORS: Record<string, string> = {
  warm: "255,140,40",
  red: "255,40,30",
  magenta: "230,40,160",
};

// An S-curve through (0,0) and (1,1); k is its steepness.
const sCurve = (x: number, k: number) => {
  const f = (v: number) => 1 / (1 + Math.exp(-k * (v - 0.5)));
  return (f(x) - f(0)) / (f(1) - f(0));
};

// A per-channel lookup table, blended with identity by STRENGTH.
const lut = (fn: (x: number) => number) => {
  const t = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    t[i] = 255 * (x + (fn(x) - x) * STRENGTH);
  }
  return t;
};

export default defineShader({
  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    const short = Math.min(w, h);

    // 1. Saturation and contrast, done by the renderer.
    ctx.filter = `saturate(${100 + 45 * STRENGTH}%) contrast(${100 + 20 * STRENGTH}%)`;
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";

    // 2. Cross-processing curves and grain, one pixel pass.
    const R = lut((x) => sCurve(x, 7));
    const G = lut((x) => sCurve(x, 5.5));
    const B = lut((x) => 0.13 + 0.72 * x); // lifted blue blacks: a yellow cast
    const d = ctx.getImageData(0, 0, w, h);
    const p = d.data;
    const g = GRAIN * 28;
    for (let i = 0; i < p.length; i += 4) {
      const n = g ? (Math.random() - 0.5) * g : 0;
      p[i] = R[p[i]] + n;
      p[i + 1] = G[p[i + 1]] + n;
      p[i + 2] = B[p[i + 2]] + n;
    }
    ctx.putImageData(d, 0, 0);

    // 3. Soft edges: a blurred copy, drawn only outside a central ellipse.
    if (SOFT_EDGES > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.ellipse(w / 2, h / 2, w * 0.38, h * 0.38, 0, 0, Math.PI * 2);
      ctx.clip("evenodd");
      ctx.filter = `blur(${Math.min(50, Math.round(short * 0.006 * SOFT_EDGES + 1))}px)`;
      ctx.globalAlpha = 0.8;
      ctx.drawImage(ctx.canvas, 0, 0);
      ctx.restore();
    }

    // 4. A heavy, slightly off-center vignette; multiply keeps colors rich.
    const cx = w * 0.5;
    const cy = h * 0.47;
    const v = ctx.createRadialGradient(
      cx,
      cy,
      short * 0.22,
      cx,
      cy,
      Math.hypot(w, h) / 2,
    );
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(0.55, `rgba(0,0,0,${0.35 * VIGNETTE})`);
    v.addColorStop(1, `rgba(0,0,0,${0.95 * VIGNETTE})`);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);

    // 5. A light leak from a corner; screen adds light.
    const color = LEAK_COLORS[LEAK];
    if (color) {
      const lx = w * 0.98;
      const ly = h * 0.08;
      const l = ctx.createRadialGradient(lx, ly, 0, lx, ly, short * 0.75);
      l.addColorStop(0, `rgba(${color},0.75)`);
      l.addColorStop(0.4, `rgba(${color},0.25)`);
      l.addColorStop(1, `rgba(${color},0)`);
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = l;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = "source-over";
  },
});
