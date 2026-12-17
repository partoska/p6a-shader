// Emoji drawn as text with a color emoji font.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image, fontNames }) {
    ctx.drawImage(image, 0, 0);
    const count = 5;
    const size = Math.round(image.width * 0.09);
    // Without a color emoji font the system's sans-serif draws what it can.
    const family = fontNames.includes("Noto Color Emoji")
      ? "Noto Color Emoji"
      : "sans-serif";
    ctx.font = `${size}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < count; i++) {
      const x = image.width * (0.1 + 0.8 * (i / (count - 1)));
      const y = image.height * (0.12 + 0.05 * Math.sin(i * 1.7));
      ctx.fillText("🎉", x, y);
    }
  },
});
