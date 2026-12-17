// An engraving in eight inks, deep sea blue to warm paper: wavy grooves that
// bend around the subject with its light, smooth in shadows and highlights.
import { defineShader } from "@partoska/p6a-shader/v1";

// From the darkest water to the paper showing through the ink.
const inks = [
  [11, 12, 38],
  [30, 30, 84],
  [76, 43, 134],
  [154, 54, 138],
  [231, 82, 105],
  [255, 142, 90],
  [255, 210, 146],
  [255, 246, 213],
];

export default defineShader({
  edit(ctx, { image }) {
    const { width, height } = image;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    const { data } = pixels;
    const pitch = Math.max(3, Math.min(width, height) / 160);

    for (let y = 0; y < height; y++) {
      const swell = 0.8 * Math.sin((2 * Math.PI * y) / height);
      for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x);
        const light =
          (0.25 * data[i] + 0.6 * data[i + 1] + 0.15 * data[i + 2]) / 255;

        // Local brightness displaces each engraved groove around the subject.
        const phase = (y + 0.22 * x) / pitch + swell + 4 * light;
        const groove = Math.max(0, 1 - 4 * Math.abs(phase - Math.round(phase)));
        // Leave the deepest shadows and the brightest highlights smooth.
        const depth = 0.64 * light * (1 - light);
        const tone = Math.max(
          0,
          Math.min(1, light * 1.16 - 0.045 - depth * groove),
        );
        const position = tone * (inks.length - 1);
        const band = Math.min(inks.length - 2, Math.floor(position));
        const mix = position - band;
        for (let c = 0; c < 3; c++) {
          data[i + c] = inks[band][c] * (1 - mix) + inks[band + 1][c] * mix;
        }
      }
    }
    ctx.putImageData(pixels, 0, 0);
  },
});
