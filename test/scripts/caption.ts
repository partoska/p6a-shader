// A bold outlined caption, word-wrapped with measureText.
import { defineShader } from "@partoska/p6a-shader/v1";

const TEXT = "WHEN THE SCRIPT RUNS FIRST TRY";

export default defineShader({
  edit(ctx, { image, fontNames }) {
    ctx.drawImage(image, 0, 0);
    const fontPx = Math.round(image.width * 0.08);
    // Anton when the app has it, else a bold built-in sans-serif.
    ctx.font = fontNames.includes("Anton")
      ? `${fontPx}px Anton`
      : `bold ${fontPx}px sans-serif`;
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.lineWidth = fontPx * 0.12;
    ctx.strokeStyle = "#000000";
    ctx.fillStyle = "#ffffff";

    const maxWidth = image.width * 0.9;
    const lines: string[] = [];
    let line = "";
    for (const word of TEXT.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) {
      lines.push(line);
    }

    const lineHeight = fontPx * 1.1;
    lines.forEach((l, i) => {
      const y = fontPx * 1.1 + i * lineHeight;
      ctx.strokeText(l, image.width / 2, y);
      ctx.fillText(l, image.width / 2, y);
    });
  },
});
