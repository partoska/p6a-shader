// A semi-transparent text watermark in a corner.
import { defineShader } from "@partoska/p6a-shader/v1";

type Corner = "br" | "bl" | "tr" | "tl";
const TEXT = "© 2026";
const CORNER: Corner = "br";

export default defineShader({
  edit(ctx, { image, fontNames }) {
    ctx.drawImage(image, 0, 0);
    const margin = Math.round(image.width * 0.03);
    const fontPx = Math.max(12, Math.round(image.width * 0.035));
    const right = CORNER.endsWith("r");
    const top = CORNER.startsWith("t");
    const family = fontNames.includes("Inter") ? "Inter" : "sans-serif";
    ctx.font = `bold ${fontPx}px ${family}`;
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = fontPx * 0.15;
    ctx.textAlign = right ? "right" : "left";
    ctx.textBaseline = top ? "top" : "bottom";
    ctx.fillText(
      TEXT,
      right ? image.width - margin : margin,
      top ? margin : image.height - margin,
    );
  },
});
