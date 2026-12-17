---
name: p6a-shader
description: Write, check and test image scripts ("shaders") for @partoska/p6a-shader — instant-film frames, date stamps, film and lomo looks, captions, info strips and other overlays — as TypeScript against its Canvas-2D-like script API, and render them on photos with the p6a-shader CLI to see the result. Use when writing, fixing or reviewing a p6a-shader script, including a Partoska photo look.
license: MIT
metadata:
  author: Partoska Laboratory
  version: "1.3.0"
---

# p6a-shader Skill

## Usage

- `/p6a-shader write a polaroid frame with the date under the photo`
- `/p6a-shader make a 90s disposable-camera look with an orange date stamp`
- `/p6a-shader this script fails with "Cannot read properties of null" on line 7, fix it`
- `/p6a-shader render look.ts on these three photos so I can compare`

## What This Skill Does

`@partoska/p6a-shader` runs image scripts on photos in a sandbox. A script is a short TypeScript (or JavaScript) module that draws the output image on a Canvas-2D-like `ctx`: the photo, then frames, text, gradients, filters or pixel effects. Scripts are written by people and LLMs and run untrusted, with no network, files or host APIs, within time, memory and drawing limits. The same script runs in Node (the CLI and the library) and in the browser (previews).

It is **not** GLSL and not a WebGL shader: never write `gl_FragColor`, `uniform` or `vec3`. "Shader" here means a script that changes how a photo looks.

## The Script

The shader always imports `@partoska/p6a-shader/v1`. Only the host chooses a
runtime. Use `runShader` from `@partoska/p6a-shader` in Node or `renderShader`
from `@partoska/p6a-shader-browser` in a browser preview. Pass shader source
as text. Keep the browser package name out of the shader itself.

Use the default supervised renderer for generated scripts, including CLI
`--check`. Each photo runs in a fresh child process. Pass font paths and
sticker buffers in the Node job's `fonts` and `stickers`. Reserve `--direct`
and `runShaderDirect()` for trusted work or a host that already supervises
one disposable process per photo. They keep the script sandbox but remove
the parent timer and crash protection.

```ts
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  // Optional: the output size, e.g. bigger than the photo for a frame.
  size({ image }) {
    const border = Math.round(Math.min(image.width, image.height) * 0.06);
    return { width: image.width + 2 * border, height: image.height + 2 * border };
  },

  // Required: draw the output. The canvas starts transparent.
  edit(ctx, { image, meta, sticker, stickerNames, fontNames }) {
    ctx.drawImage(image, 0, 0);
  },
});
```

The rules that matter most — read `references/script-api.md` for all of them before writing a script, and `references/v1.d.ts` for the exact types:

- The first statement is `import { defineShader } from "@partoska/p6a-shader/v1"`; no other imports. The module ends as `export default defineShader({ ... })` with `edit` and optionally `size`.
- No `fetch`, timers, DOM, `Image`, `Path2D`, `OffscreenCanvas`, `createPattern`, `getTransform` or loading by URL. They do not exist in the sandbox, so using one throws like any undefined name (`SCRIPT_ERROR`, such as "fetch is not defined"). `edit` and `size` must be synchronous: an `async` or generator one fails (`INVALID_SCRIPT`).
- `meta` comes from the photo's EXIF: every section except `image` and `extra` may be `null`, and so may any field. Always use `?.` and leave out what is missing.
- Size everything relative to the photo (`Math.min(image.width, image.height) * 0.05`), never in fixed pixels: the same script renders small previews and full-size photos.
- Fonts: only the families in `fontNames` (the app's, plus `sans-serif`, `serif` and `monospace`). Ask which families exist before using a named one, and fall back when it may be missing: `fontNames.includes("Caveat") ? "Caveat" : "serif"`. Sizes may be fractional (no need to round), up to 1000px by default.
- Pixel effects: one `getImageData` for the whole image, change `data` in place, one `putImageData`. Prefer `ctx.filter` and `globalCompositeOperation` when they can do the job — they are faster and use no memory.
- `Math.random()` is seeded per photo, so a re-render gives the same result. Use it freely for grain and jitter.
- Default limits: 15 s, 512 MB, 20,000 drawing operations, 50 pixel reads/writes, 64 KB of script.

## Workflow: Write, Check, Preview, Fix

Run the CLI as `p6a-shader` when it is installed, otherwise as `npx @partoska/p6a-shader`.

1. **Write** the script to a `.ts` file. Start from the closest example rather than from nothing:
   - `references/examples/polaroid.ts` — a frame bigger than the photo (`size()`), shadow, caption
   - `references/examples/date-stamp.ts` — film-camera date stamp from `meta.taken`, glow
   - `references/examples/info-strip.ts` — a strip of EXIF details under the photo, every field optional
   - `references/examples/vintage.ts` — sepia and grain with one pixel pass, a rounded frame, a title
   - the CLI's 17 presets (film strip, magazine cover, VHS, CRT, risograph, stained glass, pixel art...): `p6a-shader --list-presets` lists them, `p6a-shader --init <name> > look.ts` prints one.
2. **Check** it, with no photo needed. Do this after every change, and fix until it passes:

   ```bash
   p6a-shader --check --script look.ts --json
   ```

   It checks the script's shape and API version, then renders it on three generated photos: a landscape with full EXIF, a portrait with none (every `meta` field missing, as for a screenshot) and a 480x120 panorama. The JSON has `ok`, and for a failure `code`, `message` (naming the photo it failed on), `line` and `column`; `trials` has each photo's output size, `logs` and error. Exit code `0` means all passed, `2` the script failed.
3. **Type-check** it when TypeScript is at hand and `@partoska/p6a-shader` is installed in the folder (optional; it finds a missing `?.` before anything runs):

   ```bash
   npx -p typescript tsc --noEmit --strict --target es2023 --module nodenext --skipLibCheck look.ts
   ```
4. **Preview** it on real photos, small and fast — at least one portrait, one landscape and one without EXIF (a screenshot) when the user has them:

   ```bash
   p6a-shader --script look.ts --max-dim 1024 photo.jpg preview.jpg
   p6a-shader --script look.ts --max-dim 1024 --overwrite test-photos/ previews/   # a folder, one line per photo; --overwrite replaces earlier previews
   p6a-shader --script look.ts --extra-meta '{"event":"Summer party","date":"2026-06-14"}' --max-dim 1024 photo.jpg preview.jpg
   p6a-shader --script look.ts --location --max-dim 1024 photo.jpg preview.jpg   # give the script meta.gps
   p6a-shader --script look.ts --json --max-dim 1024 photo.jpg preview.jpg   # {api, width, height, mime, logs, stats}; add --print-meta for meta too
   p6a-shader --script look.ts --print-meta photo.jpg preview.jpg   # the meta the script saw
   ```

   Exit code `0` is done, `2` the script failed, `1` a usage error or a photo it cannot read. "Where Errors Appear" below says where to read each failure.
5. **Look** at every preview yourself before you call the script done: text readable on bright and dark parts, nothing cut off at the edges, the frame the same on portrait and landscape.
6. **Fix and repeat** from step 2. `console.log` lines come back in `logs`.
7. **Render** the originals once the previews look right: `p6a-shader --script look.ts photo.jpg out.jpg`, or a folder.

If the CLI is not available, say that the script is unchecked. If you cannot look at images, say that the result is unseen, and point out the parts most likely to need adjusting (sizes, positions, colors).

## Errors

| Code | What to do |
| --- | --- |
| `INVALID_SCRIPT` | Syntax error, wrong shape, or a wrong import: fix the line given |
| `SCRIPT_ERROR` | The script threw: usually a `null` from `meta` — add `?.` and a fallback |
| `TIMEOUT` | Too slow: fewer pixel passes, `ctx.filter` instead of loops, smaller blur |
| `MEMORY` | Too many full-size pixel copies: one `getImageData`, edit in place |
| `REJECTED` | A value the API does not allow, such as an unknown font (the message names it): change it |
| `BAD_INPUT` | Not the script's fault: a photo that cannot be read, or outputs a folder batch will not write over (the message says which) |
| `USAGE` | The command is wrong (an unknown option, a missing file): fix the command, not the script |
| `EXISTS` | Folder batches only: a file appeared at that photo's output name during the batch and was kept |

## Where Errors Appear

- **`--check --json`**: one JSON report on **stdout**, also when the script fails (`ok: false`, `code`, `message`, `line`, `column`, `trials`). Exit `2` on failure.
- **One photo with `--json`**: on success, JSON on stdout. On failure, nothing on stdout; the **last line of stderr** is JSON (`code`, `message`, `line`, `column`, `logs`).
- **Usage errors with `--json`**: one JSON line on **stderr**, `{"code": "USAGE", "message": ...}`, exit `1`, with no help text.
- **A folder with `--json`**: one JSON line per photo on **stdout** (`ok`, or `code`, `message`, `line`, `column`), then `{"summary": {...}}`. A broken script or a missing font fails once, before any photo, as one JSON line on stderr.
- **Outputs that exist**: a folder batch never writes over files. If any output exists it stops before rendering (`BAD_INPUT`, naming `--overwrite` and `--skip-existing`): pass `--overwrite` to replace earlier previews, or write to a new folder. One photo given as its own output is refused.

## Partoska

On Partoska.com a script is an event's **photo look**: the server renders every JPEG photo of the event with it, and guests see the rendered photos. Saving and turning a look on goes through the Partoska MCP tool `event-shader` or `p6a shader` in the CLI; the Partoska skills (`partoska`, `p6a`) cover that, the fonts Partoska provides, what it puts in `meta.extra`, and four ready-made looks to start from.
