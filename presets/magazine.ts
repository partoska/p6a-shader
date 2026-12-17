// The photo as a glossy magazine cover: a masthead in its own band above the
// photo (so it never covers a face), the issue line from the capture date,
// cover lines and a barcode. The title comes from meta.extra.event when the
// app gives one.
import { defineShader } from "@partoska/p6a-shader/v1";

const MONTHS = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER",
];

const HEAD = 0.3; // the masthead band, of the photo's short side

export default defineShader({
  size({ image: { width, height } }) {
    return {
      width,
      height: height + Math.round(Math.min(width, height) * HEAD),
    };
  },

  edit(ctx, { image, meta, fontNames }) {
    const w = image.width;
    const s = Math.min(w, image.height);
    const head = Math.round(s * HEAD);
    const h = ctx.canvas.height;
    const m = s * 0.045; // margin
    // Use the app's display fonts when it has them.
    const display = fontNames.includes("Anton") ? "Anton" : "sans-serif";
    const serif = fontNames.includes("Lora") ? "Lora" : "serif";
    const bold = display === "sans-serif" ? "bold " : "";

    // The band: hot pink, deeper at the bottom.
    const band = ctx.createLinearGradient(0, 0, 0, head);
    band.addColorStop(0, "#ff2e7e");
    band.addColorStop(1, "#d6125f");
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, head);

    ctx.filter = "contrast(106%) saturate(112%)";
    ctx.drawImage(image, 0, head);
    ctx.filter = "none";

    // Shade the bottom of the photo so white type reads on any photo.
    const shade = ctx.createLinearGradient(0, head, 0, h);
    shade.addColorStop(0, "rgba(0,0,0,0.25)");
    shade.addColorStop(0.12, "rgba(0,0,0,0)");
    shade.addColorStop(0.55, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.7)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, head, w, h - head);

    // The masthead, as wide as the cover allows.
    const event = meta.extra.event;
    const title = (
      typeof event === "string" && event.trim() ? event : "Moments"
    )
      .toUpperCase()
      .slice(0, 16);
    const small = s * 0.026;
    let size = Math.min(s * 0.2, 1000); // font sizes are capped at 1000px
    ctx.font = `${bold}${size}px ${display}`;
    // On very large photos the 1000px cap keeps the title a little narrower
    // than the cover.
    size = Math.min(
      size * ((w - 2 * m) / ctx.measureText(title).width),
      head - small * 2.6,
      1000,
    );
    ctx.font = `${bold}${size}px ${display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(90,0,30,0.45)";
    ctx.shadowOffsetY = size * 0.03;
    ctx.fillText(title, w / 2, head - small * 2.2, w - 2 * m);
    ctx.shadowOffsetY = 0;

    // Issue line under it.
    const t = meta.taken;
    ctx.font = `bold ${small}px sans-serif`;
    ctx.fillStyle = "#ffe14d";
    const issue = t
      ? `${MONTHS[t.month - 1]} ${t.year}  ·  THE PARTY ISSUE  ·  No. ${t.day}`
      : "THE PARTY ISSUE";
    ctx.fillText(issue, w / 2, head - small * 0.7);

    // Cover lines down the left side.
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const y0 = head + (h - head) * 0.45;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = s * 0.01;
    ctx.font = `bold ${s * 0.03}px sans-serif`;
    ctx.fillStyle = "#ffe14d";
    ctx.fillText("EXCLUSIVE", m, y0, w * 0.32);
    ctx.font = `italic ${s * 0.05}px ${serif}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText("The dance", m, y0 + s * 0.06, w * 0.32);
    ctx.fillText("that stole", m, y0 + s * 0.115, w * 0.32);
    ctx.fillText("the night", m, y0 + s * 0.17, w * 0.32);

    // The big one at the bottom.
    ctx.font = `${bold}${s * 0.085}px ${display}`;
    ctx.fillStyle = "#ffe14d";
    ctx.fillText("BEST NIGHT EVER", m, h - m * 1.1, w * 0.62);
    ctx.font = `bold ${s * 0.026}px sans-serif`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText("37 PHOTOS YOU HAVEN'T SEEN YET  ▸", m, h - m * 1.1 - s * 0.1);
    ctx.shadowBlur = 0;

    // A barcode, because covers have one.
    const bw = s * 0.17;
    const bh = s * 0.1;
    const bx = w - m - bw;
    const by = h - m - bh;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = "#111111";
    let x = bx + bw * 0.08;
    while (x < bx + bw * 0.92) {
      const bar = bw * (0.008 + Math.random() * 0.02);
      ctx.fillRect(x, by + bh * 0.1, bar, bh * 0.62);
      x += bar + bw * (0.008 + Math.random() * 0.02);
    }
    ctx.font = `${bh * 0.16}px monospace`;
    ctx.textAlign = "center";
    ctx.fillText("9 771234 567003", bx + bw / 2, by + bh * 0.93);
  },
});
