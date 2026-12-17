// A polaroid frame around the photo, with a handwritten-style caption.
import { defineShader } from "@partoska/p6a-shader/v1";

const padFor = (width: number, height: number) =>
  Math.round(Math.min(width, height) * 0.06);

export default defineShader({
  size({ image: { width, height } }) {
    const pad = padFor(width, height);
    return {
      width: width + pad * 2,
      height: height + pad * 2 + Math.round(height * 0.16),
    };
  },

  edit(ctx, { image }) {
    const pad = padFor(image.width, image.height);
    ctx.fillStyle = "#fbfaf6";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = pad * 0.3;
    ctx.drawImage(image, pad, pad);
    ctx.restore();

    const bottom = ctx.canvas.height - (pad + image.height);
    ctx.font = `italic ${Math.round(bottom * 0.35)}px serif`;
    ctx.fillStyle = "#333333";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "Summer 2026",
      ctx.canvas.width / 2,
      pad + image.height + bottom / 2,
      ctx.canvas.width - pad * 2,
    );
  },
});
