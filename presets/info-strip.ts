// A white strip under the photo with camera, exposure, date and place from
// its metadata. Every field is optional: photos without EXIF still get a
// clean strip.
import { defineShader } from "@partoska/p6a-shader/v1";

const pad2 = (n: number) => String(n).padStart(2, "0");

export default defineShader({
  size({ image }) {
    const { width, height } = image;
    return {
      width,
      height: height + Math.round(Math.max(width, height) * 0.075),
    };
  },

  edit(ctx, { image, meta, fontNames }) {
    // Inter when the app has it, else the built-in sans-serif.
    const family = fontNames.includes("Inter") ? "Inter" : "sans-serif";
    const W = ctx.canvas.width;
    const stripH = ctx.canvas.height - image.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, ctx.canvas.height);
    ctx.drawImage(image, 0, 0);

    const pad = stripH * 0.45;
    const big = Math.round(stripH * 0.26);
    const small = Math.round(stripH * 0.2);
    const { camera, exposure: ex, taken: t, gps } = meta;

    // Left: camera, lens below.
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#111111";
    ctx.font = `bold ${big}px ${family}`;
    ctx.fillText(
      camera?.model ?? "Untitled",
      pad,
      image.height + stripH * 0.36,
    );
    ctx.fillStyle = "#777777";
    ctx.font = `${small}px ${family}`;
    if (camera?.lens) {
      ctx.fillText(camera.lens, pad, image.height + stripH * 0.68, W * 0.45);
    }

    // Right: exposure, then date · place.
    const exposure = [
      ex?.focalLength35mm && `${ex.focalLength35mm}mm`,
      ex?.fNumber && `f/${ex.fNumber.toFixed(1)}`,
      ex?.exposureText,
      ex?.iso && `ISO${ex.iso}`,
    ]
      .filter(Boolean)
      .join("  ");
    const when = t
      ? `${t.year}.${pad2(t.month)}.${pad2(t.day)} ${pad2(t.hour)}:${pad2(t.minute)}`
      : null;
    const place = meta.extra.place;
    const where = typeof place === "string" ? place : (gps?.text ?? null);

    ctx.textAlign = "right";
    ctx.fillStyle = "#111111";
    ctx.font = `bold ${big}px ${family}`;
    if (exposure) {
      ctx.fillText(exposure, W - pad, image.height + stripH * 0.36);
    }
    ctx.fillStyle = "#777777";
    ctx.font = `${small}px ${family}`;
    ctx.fillText(
      [when, where].filter(Boolean).join("  ·  "),
      W - pad,
      image.height + stripH * 0.68,
      W * 0.5,
    );
  },
});
