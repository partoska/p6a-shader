import { defineShader } from "@partoska/p6a-shader/v1";

// Match the frame's mounting orientation. Swap these for a landscape frame.
const panel = { width: 480, height: 800 };

export default defineShader({
  size() {
    return panel;
  },

  edit(ctx, { image }) {
    const { width, height } = ctx.canvas;
    // Center-crop portrait and square photos to cover. Keep landscapes whole.
    let cropWidth = image.width;
    let cropHeight = image.height;
    if (image.width <= image.height) {
      const sourcePixelsPerPanelPixel = Math.min(
        image.width / width,
        image.height / height,
      );
      cropWidth = width * sourcePixelsPerPanelPixel;
      cropHeight = height * sourcePixelsPerPanelPixel;
    }

    const scale = Math.min(width / cropWidth, height / cropHeight);
    const w = Math.max(1, Math.round(cropWidth * scale));
    const h = Math.max(1, Math.round(cropHeight * scale));
    const x = Math.floor((width - w) / 2);
    const y = Math.floor((height - h) / 2);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      (image.width - cropWidth) / 2,
      (image.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      x,
      y,
      w,
      h,
    );

    // Meter only the visible photo. White margins would bias a dark panorama.
    const photo = ctx.getImageData(x, y, w, h);
    const pixels = photo.data;
    let lumaSum = 0;
    let samples = 0;
    for (let row = 0; row < photo.height; row += 4) {
      for (let col = 0; col < photo.width; col += 4) {
        const i = 4 * (row * photo.width + col);
        lumaSum +=
          0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        samples++;
      }
    }

    // Open the midtones more on dim photos. Black and white stay anchored.
    const mean = lumaSum / (255 * samples);
    const gamma = Math.max(0.78, Math.min(1, 0.72 + 0.42 * mean));
    const tone = new Uint8ClampedArray(256);
    for (let v = 0; v < tone.length; v++) {
      tone[v] = 255 * (v / 255) ** gamma;
    }

    for (let i = 0; i < pixels.length; i += 4) {
      const r = tone[pixels[i]];
      const g = tone[pixels[i + 1]];
      const b = tone[pixels[i + 2]];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      // Give vivid colors a little headroom for the frame's saturation boost.
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const soften = (0.14 * chroma) / 255;
      pixels[i] = r + (luma - r) * soften;
      pixels[i + 1] = g + (luma - g) * soften;
      pixels[i + 2] = b + (luma - b) * soften;
    }
    ctx.putImageData(photo, x, y);
  },
});
