# Script API v1

The contract scripts are written against, for people and for LLMs. Types:
[`types/v1.d.ts`](types/v1.d.ts).

A script ("shader") is a TypeScript or plain JavaScript (ES2023) module of
one shape. It runs in a sandbox with **no** `require`, other imports,
`fetch`, `process`, timers, DOM, file system or network. It gets a
Canvas-2D-like `ctx` and draws the output image. Types are removed before
the script runs and are never checked: a type error does not fail a run, a
runtime error does.

## The shape

```ts
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  // Optional. The output canvas size, e.g. to add a frame around the photo.
  // Called before edit(). Default: the size of the photo. Over the output
  // limits, the photo is shrunk and size() called again (see Limits).
  size({ image }) {
    const border = Math.round(image.width * 0.06);
    return { width: image.width + 2 * border, height: image.height + 2 * border };
  },

  // Required. Draws the output. The canvas starts transparent: draw the
  // photo first in most cases.
  edit(ctx, { image, meta, sticker, stickerNames, fontNames }) {
    ctx.drawImage(image, 0, 0);
  },
});
```

- **The first statement is the import.** Its path names the script API
  version (`/v1`); a script keeps working the same way for as long as the
  version is supported. Import only `defineShader`, by that name.
- **The script ends up as `export default defineShader({ ... })`**, with an
  object literal of `edit` and, optionally, `size`. Nothing else is
  exported.
- `edit` and `size` can be methods, arrow functions or functions declared
  elsewhere in the script (`edit: draw`). Other top-level code (constants,
  helper functions, types) is fine. The script is strict code, as every
  module is.
- With `@partoska/p6a-shader` installed, an editor types `ctx` and the
  input from the import alone; nothing needs annotating. Type-only imports
  (`import { type ShaderInput } from "@partoska/p6a-shader/v1"`) are fine.

## The input

`edit(ctx, input)` and `size(input)` get the same object:

| Field | What it is |
|---|---|
| `image` | The photo, `{ width, height }`, a `drawImage` source. Already upright (EXIF orientation applied) and possibly downscaled, also to fit what `size()` asks for into the output limits. |
| `meta` | The photo's metadata, frozen. See below. |
| `sticker(name)` | A sticker the app provides, `{ width, height }`, a `drawImage` source. Throws for an unknown name. |
| `stickerNames` | The names `sticker()` accepts. |
| `fontNames` | The font families `ctx.font` accepts: the app's, then `sans-serif`, `serif` and `monospace`. |

## Globals

| Name | What it is |
|---|---|
| `console.log/info/warn/error/debug` | Go to the run's logs (at most 100 lines of 500 characters). |
| `Math.random()` | Seeded per photo: re-rendering a photo gives the same result. |
| `Intl`, `Date`, `JSON`, typed arrays… | The standard JavaScript built-ins. |

`ctx.canvas` is `{ width, height }` of the output and also a `drawImage`
source (what is drawn so far). New pixel buffers come from
`ctx.createImageData(width, height)`.

## Photo metadata (`meta`)

Read from the photo's EXIF, cleaned and frozen. **Any section but `image` and
`extra` can be `null`** (screenshots, edited and messaging-app photos often
have no EXIF), and so can any field inside one: always use `?.` and a
fallback.

```ts
meta = {
  image:    { originalWidth: 4032, originalHeight: 3024, megapixels: 12.2, format: "jpeg", hasExif: true },
  taken:    { local: "2026-06-14T19:42:10", offset: "+02:00", datetime: "2026-06-14T19:42:10+02:00",
              year: 2026, month: 6, day: 14, hour: 19, minute: 42, second: 10, weekday: 0 }, // 0 = Sunday
  camera:   { make: "Apple", model: "iPhone 15 Pro", lens: "…", software: "17.5" },
  exposure: { exposureTime: 0.004, exposureText: "1/250s", fNumber: 1.78, iso: 80,
              focalLength: 6.765, focalLength35mm: 24, flash: false },
  gps:      { lat: 50.0867611, lon: 14.4266667, altitude: 235.1, speedKmh: 42.5,
              direction: 271.5, directionRef: "true", timeUtc: "2026-06-14T17:42:10Z",
              text: "50.08676° N, 14.42667° E" },  // null unless the app allows location
  author:   { artist: "…", copyright: "…", description: "…" },
  extra:    { event: "…", date: "…", link: "…" },  // whatever the app adds; {} when nothing
}
```

`meta.gps.speedKmh` is often missing (many Android phones do not record it):
hide what you cannot show rather than printing `null`.

**Dates:** print the camera's own time, not the server's. Format the
wall-clock value as UTC:

```ts
new Date(meta.taken.local + "Z").toLocaleString("cs-CZ", { timeZone: "UTC", dateStyle: "long", timeStyle: "short" })
// "14. června 2026 v 19:42"
```

or build the text from `meta.taken.year`, `.month`, `.day` and so on.

## `ctx` methods

- Rectangles: `fillRect`, `strokeRect`, `clearRect`, `rect`, `roundRect(x, y, w, h, radii)`
- Paths: `beginPath`, `closePath`, `moveTo`, `lineTo`, `arc`, `arcTo`, `ellipse`,
  `quadraticCurveTo`, `bezierCurveTo`, `fill([fillRule])`, `stroke()`, `clip([fillRule])`
- Transforms: `save`, `restore`, `translate`, `rotate`, `scale`, `transform`,
  `setTransform(a, b, c, d, e, f)`, `resetTransform`
- Lines: `setLineDash(array)`, `getLineDash()`
- Text: `fillText(text, x, y[, maxWidth])`, `strokeText(…)`, `measureText(text)` →
  `{ width, actualBoundingBoxAscent, actualBoundingBoxDescent, actualBoundingBoxLeft, actualBoundingBoxRight }`
- Images: `drawImage(source, dx, dy)`, `drawImage(source, dx, dy, dw, dh)`,
  `drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh)`; the source is `image`, `ctx.canvas` or `sticker(name)`
- Gradients: `createLinearGradient`, `createRadialGradient`, `createConicGradient`, then `.addColorStop(offset, color)`
- Pixels: `getImageData(x, y, w, h)`, `putImageData(imageData, x, y)` (3-argument form only), `createImageData(w, h)`

## `ctx` properties

`fillStyle`, `strokeStyle` (CSS color or gradient), `lineWidth` (≤ 2000),
`lineCap`, `lineJoin`, `miterLimit`, `lineDashOffset`, `globalAlpha`,
`globalCompositeOperation` (all standard modes: `multiply`, `screen`,
`overlay`, `soft-light`, `color`…), `font`, `textAlign`, `textBaseline`,
`shadowBlur` (≤ 100), `shadowColor`, `shadowOffsetX/Y`,
`imageSmoothingEnabled`, `imageSmoothingQuality` and `filter`.

`filter` takes up to 5 space-separated functions: `blur(Npx)` (N ≤ 50, one
blur at most), `grayscale()`, `sepia()`, `invert()`, `opacity()`,
`saturate()`, `brightness()`, `contrast()`, `hue-rotate(Ndeg)`; or `none`. It
applies to the drawing calls that follow: `ctx.filter = "grayscale(100%)";
ctx.drawImage(image, 0, 0)` is the fastest grayscale.

One drawing call cannot use a shadow and a filter together: while `filter`
is not `none`, keep `shadowBlur`, `shadowOffsetX` and `shadowOffsetY` at 0
(set them in `save()` … `restore()` for the shadowed calls).

## Fonts

`font` is `[style] [weight] <size>px <family>[, <family>...]`, e.g.
`"bold 48px Inter"` or `"italic 32px Caveat"`.

- **Families:** every family must be in `fontNames`: one the app provides,
  or `sans-serif`, `serif` or `monospace`. Which families exist is up to the
  app (Partoska lists them with the presets). Fall back when a family may be
  missing:

  ```ts
  const family = fontNames.includes("Caveat") ? "Caveat" : "serif";
  ctx.font = `italic ${s * 0.06}px ${family}`;
  ```

- **Size:** any number of pixels above 0, fractions included, so there is no
  need to round. At most 1000px by default (see Limits): bigger glyphs are
  much more expensive to draw.

An unknown family or a size out of range fails the run with `REJECTED`, and
the message says which.

## Not supported

`Path2D`, `createPattern`, `isPointInPath`, `getTransform`, the 7-argument
`putImageData`, `OffscreenCanvas`, `Image`/`new Image()`, async code, timers,
imports other than `defineShader`, and loading anything by URL.

None of these exist in the sandbox: using one throws like any undefined
name, and the run fails with `SCRIPT_ERROR` ("Path2D is not defined",
"ctx.createPattern is not a function"). `edit` and `size` must be
synchronous: an `async` or generator one fails with `INVALID_SCRIPT`
(inline or named, as in `edit: draw`), and one that returns a Promise or an
iterator when it runs with `SCRIPT_ERROR`.

## Limits (defaults; the app may change them)

| Limit | Default |
|---|---|
| Wall time for the whole run (soft, see below) | 15 s |
| Memory (the script's heap; approximate) | 512 MB (one full `getImageData` of a 12 MP photo is ~48 MB) |
| Drawing operations | 20,000 |
| Segments in one path (`arc`, `arcTo`, curves and `roundRect` count 2, `ellipse` 3; `beginPath()` starts a new path) | 1,000 |
| `getImageData` + `putImageData` calls | 50 |
| Text per call | 500 characters |
| `font` size | 1000 px |
| Output canvas | longest side ≤ 8192, ≤ 64 MP |
| Script size | 64 KB |

**A `size()` over the output limits is fitted, not rejected**, when that
takes shrinking the photo to no less than a quarter of its size. Say a
48 MP photo (8064 × 6048) in a frame: `size()` asks for 8790 × 7742, so the
photo `size()` and `edit()` get is shrunk by the same factor (0.932), to
7515 × 5636, and `size()` is called again for it. Size the output from
`image`, as a frame around it, and this works by itself; `size()` may be
called more than once, so keep it free of side effects. A size that does not
fit even then fails with `REJECTED`.

Caps like `shadowBlur` ≤ 100 and the `font` size do not grow with the photo,
so clamp values you size from it: `Math.min(100, s * 0.02)`.

The time limit is soft. It is checked between drawing calls, and one call
cannot be stopped once it has started, so a run can end after the limit by
as much as its slowest call: up to about 3.5 s on a 64 MP canvas (much less
on usual photo sizes). It then fails with `TIMEOUT`.

## Errors

| Code | Meaning |
|---|---|
| `INVALID_SCRIPT` | Syntax error, not the shape above, or an unsupported API version |
| `SCRIPT_ERROR` | The script threw (the message and the line are given) |
| `TIMEOUT` | It ran past the time limit |
| `MEMORY` | It went over the memory limit |
| `REJECTED` | It used something outside the lists above (the message says what). Fails the run even if the script catches it. |
| `BAD_INPUT` | The photo could not be used; not the script's fault |

## Good practice

- Size everything relative to the photo: `Math.min(image.width, image.height) * 0.04`,
  never `20`. The same script runs on small previews and on full-size photos.
  Clamp what has a cap (`shadowBlur`, `lineWidth`, `font` size), and test
  on a large photo (48 MP) as well as a small one.
- Pixel buffers you add cost memory too: a `Float32Array` per pixel of a
  48 MP photo is ~190 MB. Use the smallest type that holds the value
  (`Uint8Array`, `Uint16Array`).
- For pixel effects, call `getImageData` **once** for the whole image, change
  `data` in place, then call `putImageData` once. An extra full-size copy can
  exceed the memory limit on big photos.
- Prefer `ctx.filter` and `globalCompositeOperation` to pixel loops when they
  can do the job: they are faster.
- Text over a photo must stay readable on any background: give it a shadow,
  an outline (`strokeText`) or a band behind it.
- Read `meta` defensively and leave out what is missing.
