// The photo on an old CRT television: a bulging screen with dark corners,
// PAL scan lines that bend with the glass (bright parts swell the beam), an
// RGB aperture grille, a little misconvergence, bloom, a glass reflection
// and the set's plastic cabinet with a power light and knobs.
import { defineShader } from "@partoska/p6a-shader/v1";

const LINES = 288; // one PAL field: half of its 576 visible lines
const CURVE = 0.17; // screen bulge
const BEZEL = 0.09; // cabinet around the screen, of the photo's short side

const bezelOf = (w: number, h: number) => Math.round(Math.min(w, h) * BEZEL);

export default defineShader({
  size({ image: { width, height } }) {
    const b = bezelOf(width, height);
    return { width: width + 2 * b, height: height + 3.4 * b };
  },

  edit(ctx, { image }) {
    const w = image.width;
    const h = image.height;
    const s = Math.min(w, h);
    const b = bezelOf(w, h);
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const radius = s * 0.09;

    // The picture as the tube receives it: a touch soft and saturated.
    ctx.filter = "saturate(125%) contrast(108%)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";
    const src = ctx.getImageData(0, 0, w, h).data;
    ctx.fillStyle = "#050505";
    ctx.fillRect(0, 0, W, H);

    const out = ctx.createImageData(w, h);
    const p = out.data;
    // Bilinear sample of one channel; black outside the picture.
    const sample = (x: number, y: number, c: number) => {
      if (x < 0 || y < 0 || x > w - 1 || y > h - 1) {
        return 0;
      }
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = x - x0;
      const fy = y - y0;
      const a =
        src[4 * (y0 * w + x0) + c] * (1 - fx) + src[4 * (y0 * w + x1) + c] * fx;
      const d =
        src[4 * (y1 * w + x0) + c] * (1 - fx) + src[4 * (y1 * w + x1) + c] * fx;
      return a * (1 - fy) + d * fy;
    };
    const lines = Math.min(LINES, h / 3); // at least 3 px a line on small previews
    const triad = Math.max(3, Math.round(w / 520) * 3); // aperture grille pitch
    const stripe = triad / 3;
    for (let y = 0; y < h; y++) {
      const v = (y / h) * 2 - 1;
      const flicker = 1 + (Math.random() - 0.5) * 0.04; // each line a little different
      for (let x = 0; x < w; x++) {
        const u = (x / w) * 2 - 1;
        // Barrel distortion: where on the flat picture this point of the
        // curved glass looks.
        const cu = u * (1 + CURVE * v * v) * 0.985;
        const cv = v * (1 + CURVE * u * u) * 0.985;
        const i = 4 * (y * w + x);
        if (Math.abs(cu) > 1 || Math.abs(cv) > 1) {
          p[i] = p[i + 1] = p[i + 2] = 4;
          p[i + 3] = 255;
          continue;
        }
        const sx = ((cu + 1) / 2) * (w - 1);
        const sy = ((cv + 1) / 2) * (h - 1);
        // The three guns do not quite meet towards the edges.
        const mis = cu * s * 0.003;
        const r = sample(sx + mis, sy, 0);
        const g = sample(sx, sy, 1);
        const bl = sample(sx - mis, sy, 2);
        const lum = (0.3 * r + 0.59 * g + 0.11 * bl) / 255;

        // Scan lines follow the curved glass; bright lines run wider.
        const line = ((cv + 1) / 2) * lines;
        const dist = Math.abs(line - Math.floor(line) - 0.5) * 2; // 0 mid-line, 1 between
        const beam = 0.45 + 0.45 * lum;
        const scan = Math.exp(-((dist / beam) ** 2) * 2.2);

        // Aperture grille: each column lights one phosphor color most.
        const phosphor = Math.floor(x / stripe) % 3;
        const vignette = 1 - 0.32 * ((cu * cu + cv * cv) / 2) ** 1.3;
        const k = 1.75 * scan * vignette * flicker;
        p[i] = r * k * (phosphor === 0 ? 1 : 0.74);
        p[i + 1] = g * k * (phosphor === 1 ? 1 : 0.74);
        p[i + 2] = bl * k * (phosphor === 2 ? 1 : 0.74);
        p[i + 3] = 255;
      }
    }
    ctx.putImageData(out, b, b);

    const screen = () => {
      ctx.beginPath();
      ctx.roundRect(b, b, w, h, radius);
    };

    // Phosphor bloom and the glass: only on the screen.
    ctx.save();
    screen();
    ctx.clip();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.45;
    ctx.filter = `blur(${Math.min(50, s * 0.008)}px)`;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    const glare = ctx.createLinearGradient(b, b, b + w * 0.55, b + h * 0.7);
    glare.addColorStop(0, "rgba(255,255,255,0.16)");
    glare.addColorStop(0.45, "rgba(255,255,255,0.03)");
    glare.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glare;
    ctx.fillRect(b, b, w, h);
    // The glass curves away at its rim: darker edges.
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "rgba(0,0,0,0.9)";
    ctx.shadowBlur = Math.min(100, s * 0.04); // shadowBlur is capped at 100
    ctx.lineWidth = s * 0.03;
    ctx.strokeStyle = "rgba(0,0,0,0.8)";
    screen();
    ctx.stroke();
    ctx.restore();

    // The cabinet: everything but the screen.
    const body = ctx.createLinearGradient(0, 0, 0, H);
    body.addColorStop(0, "#3a3836");
    body.addColorStop(0.5, "#262422");
    body.addColorStop(1, "#171615");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.roundRect(b, b, w, h, radius);
    ctx.fill("evenodd");
    // A lit lip around the screen opening.
    ctx.lineWidth = b * 0.08;
    ctx.strokeStyle = "#4a4744";
    ctx.beginPath();
    ctx.roundRect(
      b - b * 0.04,
      b - b * 0.04,
      w + b * 0.08,
      h + b * 0.08,
      radius * 1.05,
    );
    ctx.stroke();

    // The control panel under the screen.
    const panelY = b + h + b * 1.2;
    ctx.font = `bold ${b * 0.3}px sans-serif`;
    ctx.fillStyle = "#8d8780";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("P 6 A   C O L O R", b, panelY);
    // Power light.
    ctx.fillStyle = "#ff3b2f";
    ctx.shadowColor = "#ff3b2f";
    ctx.shadowBlur = Math.min(100, b * 0.35);
    ctx.beginPath();
    ctx.arc(W / 2, panelY, b * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Two knobs.
    for (const kx of [W - b * 2.6, W - b * 1.4]) {
      const knob = ctx.createRadialGradient(
        kx - b * 0.12,
        panelY - b * 0.12,
        b * 0.05,
        kx,
        panelY,
        b * 0.42,
      );
      knob.addColorStop(0, "#6b6762");
      knob.addColorStop(1, "#1d1c1b");
      ctx.fillStyle = knob;
      ctx.beginPath();
      ctx.arc(kx, panelY, b * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a8a29a";
      ctx.lineWidth = b * 0.06;
      ctx.beginPath();
      ctx.moveTo(kx, panelY);
      ctx.lineTo(kx + b * 0.22, panelY - b * 0.22);
      ctx.stroke();
    }
  },
});
