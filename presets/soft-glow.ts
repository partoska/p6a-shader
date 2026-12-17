// A dreamy glow: a blurred, brightened copy blended with screen.
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image }) {
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.5;
    ctx.filter = "blur(12px) brightness(110%)";
    ctx.drawImage(image, 0, 0);
  },
});
