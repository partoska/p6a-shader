<p align="center">
  <img src="img/logo-mark.svg" width="180" alt="p6a-shader logo: an instant photo half turned into pixels">
</p>

# Partoska Shader

[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Build](https://github.com/partoska/p6a-shader/actions/workflows/build.yml/badge.svg)](https://github.com/partoska/p6a-shader/actions/workflows/build.yml)
[![Node package](https://img.shields.io/npm/v/@partoska/p6a-shader.svg?label=npm%20node)](https://www.npmjs.com/package/@partoska/p6a-shader)
[![Browser package](https://img.shields.io/npm/v/@partoska/p6a-shader-browser.svg?label=npm%20browser)](https://www.npmjs.com/package/@partoska/p6a-shader-browser)
[![Node](https://img.shields.io/badge/node-24%20%7C%2026-339933.svg?logo=node.js&logoColor=white)](#requirements)
[![Types](https://img.shields.io/badge/types-included-3178c6.svg?logo=typescript&logoColor=white)](types/v1.d.ts)

**One shader. Two runtimes.** Write a photo effect in TypeScript, preview it
in your browser and render a folder of originals with the same script.

A **shader** here is a short TypeScript or JavaScript function that draws on a
Canvas-2D-like context: an instant-film frame, a date stamp, a lomo look, a
speed overlay. People write them. LLMs write them. Somebody's cousin who
"knows a bit of JavaScript" writes them. So `p6a-shader` treats every script
as hostile: no network, no files, no host APIs, every drawing call checked
against an allowlist, and limits on time and drawing. It still
renders your polaroid. What those limits do and don't promise, and how to
deploy it, is in [Running untrusted scripts](#running-untrusted-scripts).

It powers the photo looks in [Partoska](https://www.partoska.com), where it
can run over event photos on the server and in the browser for live previews.

**[Try p6a-shader in your browser →](https://www.partoska.com/en/features/photo-looks)**
Eleven looks. Live TypeScript editor. No installation. No account.

<table>
  <tr>
    <td align="center" valign="top"><img src="img/wedding.jpg" width="260" alt="A bride and a flower girl dancing at a wedding"><div>the photo, as it was taken</div><div><a href="https://www.partoska.com/en/features/photo-looks">try them on yours</a></div></td>
    <td align="center" valign="top"><img src="img/film-strip.jpg" width="260" alt="The photo as a frame on a strip of 35mm film with sprocket holes and edge print"><div><a href="presets/film-strip.ts"><code>film-strip.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=film-strip">try it live</a></div><div>35mm film, date in the edge print</div></td>
    <td align="center" valign="top"><img src="img/polaroid.jpg" width="260" alt="The photo in an instant-film frame with a caption"><div><a href="presets/polaroid.ts"><code>polaroid.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=polaroid">try it live</a></div><div>instant film with a caption</div></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="img/location-map.jpg" width="260" alt="A globe in the lower left of the photo with a red pin at sample GPS coordinates for Prague"><div><a href="presets/location-map.ts"><code>location-map.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=location-map">try it live</a></div><div>a globe pinned to the photo’s GPS location</div></td>
    <td align="center" valign="top"><img src="img/lomo.jpg" width="260" alt="The photo with a lomo look, vignette and light leak"><div><a href="presets/lomo.ts"><code>lomo.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=lomo">try it live</a></div><div>cross-processed lomo, light leak</div></td>
    <td align="center" valign="top"><img src="img/info-strip.jpg" width="260" alt="The photo with a strip of camera and exposure details"><div><a href="presets/info-strip.ts"><code>info-strip.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=info-strip">try it live</a></div><div>the camera's details, from EXIF</div></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="img/magazine.jpg" width="260" alt="The photo as a magazine cover with a pink masthead, cover lines and a barcode"><div><a href="presets/magazine.ts"><code>magazine.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=magazine">try it live</a></div><div>a cover, title from the event</div></td>
    <td align="center" valign="top"><img src="img/vhs.jpg" width="260" alt="The photo as a paused VHS tape with color bleed, tracking glitches and a PLAY overlay"><div><a href="presets/vhs.ts"><code>vhs.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=vhs">try it live</a></div><div>a paused tape, with its timestamp</div></td>
    <td align="center" valign="top"><a href="img/crt-tv-detail.jpg"><img src="img/crt-tv.jpg" width="260" alt="The photo on an old CRT television with a curved screen and scan lines"></a><div><a href="presets/crt-tv.ts"><code>crt-tv.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=crt-tv">try it live</a></div><div>a curved CRT with <a href="img/crt-tv-detail.jpg">PAL scan lines</a></div></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="img/risograph.jpg" width="260" alt="The photo as a two-ink pink and blue risograph halftone print"><div><a href="presets/risograph.ts"><code>risograph.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=risograph">try it live</a></div><div>two-ink halftone print</div></td>
    <td align="center" valign="top"><img src="img/pixel-art.jpg" width="260" alt="The photo as dithered 8-bit pixel art"><div><a href="presets/pixel-art.ts"><code>pixel-art.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=pixel-art">try it live</a></div><div>dithered 8-bit pixel art</div></td>
    <td align="center" valign="top"><img src="img/stained-glass.jpg" width="260" alt="The photo as a stained-glass window of colored panes"><div><a href="presets/stained-glass.ts"><code>stained-glass.ts</code></a> · <a href="https://www.partoska.com/en/features/photo-looks?look=stained-glass">try it live</a></div><div>a stained-glass window</div></td>
  </tr>
</table>

Same photo, eleven scripts, from a polite strip of EXIF to full
stained-glass extravaganza. Zero retouchers harmed. Each one is a single
file of plain Canvas code and renders a 12 MP photo
in under two seconds. They ship as [presets](presets/), with six more:
date stamps, vintage, vignette, soft glow, a pencil sketch and an
engraving. [`test/scripts/`](test/scripts/) has captions, stickers and
watermarks.

To render the gallery yourself, clone this repository and run them on
[`img/wedding.jpg`](img/wedding.jpg), which carries demo EXIF (an iPhone 15
Pro, 13 June 2026, GPS in Prague) for the dates, camera details and globe:

```bash
npm install && npm run build && mkdir -p out
for s in film-strip info-strip polaroid lomo magazine vhs crt-tv risograph pixel-art stained-glass; do
  ./dist/cli.js --preset $s --seed wedding \
    --extra-meta '{"event":"Wedding"}' img/wedding.jpg out/$s.jpg
done
# The globe needs the photo's GPS, which a script only gets with --location.
./dist/cli.js --preset location-map --location img/wedding.jpg out/location-map.jpg
```

The scripts use Lora, Inter and Anton when you pass them (`--font
"Lora=Lora-Italic.ttf"`) and fall back to `serif` and `sans-serif`
otherwise, so the text looks a little different without them.

## Features

- **One script, two runtimes.** The same file renders in **Node** (CLI and
  library: isolated-vm runs it, Skia draws it, sharp decodes and encodes) and
  in the **browser** (a Web Worker on an OffscreenCanvas) for previews.
- **The Canvas 2D API you already know.** Paths, text, gradients, transforms,
  `filter`, composite modes and `getImageData`, with a small, documented
  [list of exceptions](SCRIPT_API.md#not-supported).
- **TypeScript out of the box.** Types are stripped before the run, and error
  lines still point into the script as you wrote it.
- **Typed from the import alone.** Install the package and your editor
  autocompletes `ctx`, `meta` and friends; no annotations needed.
- **Photo metadata, cleaned up.** Date taken (in the camera's own time),
  camera, lens, exposure, GPS (only if you allow it), frozen and
  null-safe.
- **Deterministic.** `Math.random()` is seeded per photo, so re-rendering a
  photo gives the same grain, the same confetti, the same result.
- **EXIF survives.** JPEG output keeps the photo's EXIF.
- **Versioned script API.** Scripts import `/v1`; a breaking change becomes
  `/v2`, and `/v1` scripts keep working.
- **Structured errors.** Every failure is a code, a message, a line and a
  column, as JSON on the command line.
- **Made for agents.** `--check` tries a script on generated photos and
  answers in JSON, and the included agent skill teaches Claude Code, Codex,
  Cursor and friends to [check, preview and fix](#writing-scripts-with-an-ai-agent)
  their scripts until they actually run.

## Quick start

| What you want to do | Install |
| --- | --- |
| [Render in Node.js](#library-node) or use the CLI | `npm install @partoska/p6a-shader` |
| [Preview in the browser](#browser) with zero npm dependencies | `npm install @partoska/p6a-shader-browser` |

Both packages ship the same presets, script types and versioned API.
Every shader starts with `import { defineShader } from "@partoska/p6a-shader/v1"`.

Try a look on any photo, with nothing to write:

```bash
npx @partoska/p6a-shader --preset film-strip photo.jpg film.jpg
```

`--list-presets` shows all 17. Each is an ordinary script: print one and
make it yours.

```bash
npm install -g @partoska/p6a-shader
p6a-shader --init film-strip > look.ts     # edit it, then:
p6a-shader --script look.ts photo.jpg out.jpg
```

Or start from scratch. Save this as `stamp.ts`:

```ts
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  edit(ctx, { image, meta }) {
    // A warm film look...
    ctx.filter = "sepia(40%) contrast(110%)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";

    // ...and the orange date stamp every 90s disposable camera had.
    const s = Math.min(image.width, image.height);
    ctx.font = `${s * 0.05}px monospace`;
    ctx.fillStyle = "#ff9d2e";
    ctx.textAlign = "right";
    ctx.fillText(meta.taken?.local.slice(0, 10) ?? "", image.width - s * 0.04, image.height - s * 0.04);
  },
});
```

Run it:

```bash
p6a-shader --script stamp.ts photo.jpg out.jpg
```

That's it. Everything a script can do is in [SCRIPT_API.md](SCRIPT_API.md),
written for people and LLMs alike; the types are in
[`types/v1.d.ts`](types/v1.d.ts), imported as `@partoska/p6a-shader/v1`.

> [!TIP]
> Size everything relative to the photo (`s * 0.05`, never `20`). The same
> script runs on a 1024 px preview and on a 48 MP original.

## Writing scripts with an AI agent

p6a-shader is built for scripts an LLM writes: one script shape, an API
it already knows from the Canvas, types, and errors with a code and a line.
The CLI gives an agent everything it needs to check its own work, and the
[agent skill](#agent-skill) teaches it this loop:

1. **Start** from the closest preset, or from nothing:

   ```bash
   p6a-shader --init polaroid > look.ts
   ```

2. **Check** it. No photo needed: `--check` checks the script's shape and
   API version, then renders it on three generated photos chosen to break
   what scripts most often get wrong: a landscape with full EXIF, a
   portrait with none (every `meta` field missing, as for a screenshot) and
   a small panorama. It writes nothing.

   ```bash
   p6a-shader --check --script look.ts --json
   ```

   ```json
   {"ok":false,"api":1,"code":"SCRIPT_ERROR","message":"portrait without EXIF: Cannot read properties of null (reading 'model')","line":7,"column":30,"trials":[...]}
   ```

   Each trial reports its output size, its `console.log` lines and any
   error with its line and column. Exit code `0` means all passed, `2` the
   script failed.

3. **Type-check** it (optional, catches the same mistakes before they
   run), where `@partoska/p6a-shader` is installed:

   ```bash
   npx -p typescript tsc --noEmit --strict --target es2023 --module nodenext --skipLibCheck look.ts
   ```

   ```text
   look.ts(7,18): error TS18047: 'meta.camera' is possibly 'null'.
   ```

4. **Preview** on a real photo, small and fast:

   ```bash
   p6a-shader --script look.ts --max-dim 1024 --json photo.jpg preview.jpg
   ```

5. **Look** at `preview.jpg` and fix what is wrong: text you can't read,
   something cut off at an edge, a frame that differs between portrait and
   landscape. `--print-meta` shows what the photo tells a script. Back to
   step 2.

6. **Render** the original, or a whole folder:

   ```bash
   p6a-shader --script look.ts photo.jpg out.jpg
   p6a-shader --script look.ts ./photos/ ./rendered/
   ```

## Requirements

- **Node library and CLI only.** Use Node 24 or 26. isolated-vm 7 ships prebuilt binaries for these on:

  | OS      | Architectures                 |
  | ------- | ----------------------------- |
  | macOS   | arm64                         |
  | Linux   | x64, arm64 (glibc and musl)   |
  | Windows | x64                           |

  Other versions and platforms compile it from source.
- **Node startup.** The CLI and `runShader()` set `--no-node-snapshot` for
  the renderer. Your app can start with ordinary `node app.js`. Only
  `runShaderDirect()` needs `node --no-node-snapshot app.js`.
- **Browser.** Use a browser with Web Workers and OffscreenCanvas. Safari
  works too, with a JavaScript fallback for `ctx.filter`. The browser
  package has no Node version requirement or native dependencies.

## Writing scripts

A script is a module of exactly one shape:

```ts
import { defineShader } from "@partoska/p6a-shader/v1";

export default defineShader({
  // Optional: the output size, e.g. to add a frame around the photo.
  size({ image }) {
    const border = Math.round(image.width * 0.06);
    return { width: image.width + 2 * border, height: image.height + 2 * border };
  },

  // Required: draw the output. The canvas starts transparent.
  edit(ctx, { image, meta, sticker, stickerNames, fontNames }) {
    ctx.drawImage(image, 0, 0);
  },
});
```

- The import comes first and names the **script API version** (`v1`).
  `check()` reads it back, so you can store it next to the script.
- Nothing else is imported or exported. Helpers, constants and types at the
  top level are fine.
- Fonts and stickers come from whoever runs the script (`--font`,
  `--sticker`, or the job’s `fonts` and `stickers`), never from the script itself.
  `fontNames` and `stickerNames` say what is there, so a script can fall
  back gracefully; `sans-serif`, `serif` and `monospace` always work:

  ```ts
  const family = fontNames.includes("Lora") ? "Lora" : "serif";
  ctx.font = `italic ${s * 0.06}px ${family}`;   // fractional px are fine
  ```
- A script that asks the API for something it won't do (an unknown font, a
  10,000 px blur) fails with `REJECTED` and a message that says what. One
  that uses something the sandbox lacks (`fetch`, `new Image()`) throws like
  any undefined name: `SCRIPT_ERROR`.

Since a script is also a plain ES module, you can import it, unit-test it or
lint it like any other file.

## CLI

```text
p6a-shader (--script <file> | --preset <name>) [options] <input> <output>
p6a-shader (--script <file> | --preset <name>) [options] <folder> <out-folder>
p6a-shader --check (--script <file> | --preset <name>) [--json]
p6a-shader --list-presets
p6a-shader --init <preset> > look.ts

  <input>, <output>       Files; "-" is stdin / stdout. Or folders, below.
  --script <file|->       The script to run.
  --preset <name>         A built-in script instead (see --list-presets).
  --list-presets          List the built-in scripts.
  --init <preset>         Print a built-in script, to start your own from.
  --check                 Check the script without a photo: its shape, then
                          trial renders on three generated photos.
  --direct                Run in this process with the script sandbox.
                          For one photo or --check only. Skips supervision.
  --font <family=file>    Register a TTF/OTF font for ctx.font. Repeatable;
                          repeat a family to add its weights and styles.
  --sticker <name=file>   Make an image available as sticker(name). Repeatable.
  --extra-meta <json>     The script's meta.extra, e.g. '{"event":"Summer party"}'.
  --location              Give the script GPS and keep it in the copied EXIF.
  --seed <text>           Seed for Math.random (e.g. the photo's id).
  --max-dim <px>          Downscale the photo to this longest side first.
  --format <fmt>          jpeg, png or webp (default: from the output name).
  --quality <1-100>       JPEG/WebP quality (default 90).
  --no-exif               Do not copy the photo's EXIF into a JPEG output.
  --timeout <ms>          Script budget (default 15000). The supervisor kills
                          a stuck renderer after this plus 15000 ms.
  --memory <MB>           The script's heap limit (default 512; approximate).
  --json                  Print {api, width, height, mime, logs, stats} to
                          stdout (and meta with --print-meta).
  --print-meta            Print the meta object the script saw to stdout.

  With folders:
  --jobs <n>              Photos at a time (default: one per core, at most one
                          per 2.5 GB of memory or of a container's limit).
  --recursive             Include subfolders, mirrored in <out-folder>.
  --skip-existing         Leave photos whose output already exists.
  --overwrite             Replace outputs that already exist.
```

For example, the polaroid above with its real font, a stable seed and a peek
at what came out:

```bash
p6a-shader --preset polaroid \
  --font "Lora=Lora-Italic.ttf" \
  --seed IMG_0042 \
  --json \
  photo.jpg polaroid.jpg
```

`--json` and `--print-meta` need an output file, not stdout. `--print-meta`
is the quickest way to find out what your photo actually tells a script;
with `--json` it becomes the `meta` field of the one JSON object printed.

Exit codes: `0` done; `1` usage error, bad photo (`BAD_INPUT`) or internal
error; `2` the script failed. On `1` and `2` the last line of stderr is JSON
(a usage error prints the help instead, unless you pass `--json`):

```json
{"code":"SCRIPT_ERROR","message":"Cannot read properties of null (reading 'x')","line":7,"column":13,"logs":[]}
```

| Code | Meaning |
|---|---|
| `INVALID_SCRIPT` | Syntax error, wrong shape, or an unsupported API version |
| `SCRIPT_ERROR` | The script threw |
| `TIMEOUT` | It ran past the time limit |
| `MEMORY` | It went over the memory limit |
| `REJECTED` | It used something outside the API (the message says what) |
| `BAD_INPUT` | An input such as a photo, font or sticker could not be used |
| `ERROR` | The renderer failed to start, crashed or returned an invalid response |
| `USAGE` | The command line was wrong (only with `--json`; without it, the help text) |

`line` and `column` point into the script as written, TypeScript included.

### A folder of photos

Give folders instead of files to render a whole event:

```bash
p6a-shader --preset polaroid --jobs 4 ./photos/ ./rendered/
```

```text
[1/3] IMG_0041.jpg  ok  1840 ms
[2/3] IMG_0042.png  ok  2210 ms
[3/3] IMG_0043.jpg  BAD_INPUT  Could not decode image: ...
Rendered 2 of 3 in 4.1 s, 1 failed (1 BAD_INPUT) [3 at a time]
```

- It takes JPEG, PNG, WebP, AVIF and TIFF, and keeps each photo's name.
  The format stays the same unless you pass `--format`; AVIF and TIFF
  become JPEG.
- The script, fonts and stickers are checked once, before any photo, so a
  broken script fails once, not once per photo.
- Each photo renders in its own process, which is killed (`SIGKILL`) if it
  runs 15 s past `--timeout`. A photo that crashes, runs out of memory or
  is killed fails alone. Its output is written under a hidden temporary
  name of its own and put in place when done, so `--skip-existing` never
  mistakes a half-written file for a finished one.
- Your photos are never written over. A batch refuses an `<out-folder>`
  that is the input folder under another name (a link, or another letter
  case on macOS and Windows), an output that is one of the input photos,
  and two photos that would end up as one file (`DSC001.jpg` and
  `dsc001.png` with `--format jpeg` where letter case is ignored, or
  output subfolders that link to one folder). It checks all of this before
  the first photo.
- If any output already exists, the batch stops before rendering: pass
  `--overwrite` to replace them, or `--skip-existing` to keep them. A file
  that appears at an output's name during the batch (another batch into the
  same folder) is kept as well: without `--overwrite`, that photo fails with
  `EXISTS` (or is skipped with `--skip-existing`).
- `--seed` defaults to the photo's path within the folder, so every photo
  gets its own randomness and a re-run gives the same pictures. `--seed X`
  makes it `X:<path>`.
- Progress goes to stderr. `--json` prints one JSON line per photo to
  stdout (`input`, `output`, `ok`, `ms`, `width`, `height`, or `code`,
  `message`, `line`, `column`), then `{"summary": {...}}`.
- Exit code: `0` when every photo rendered or was skipped, `2` when any
  failed because of the script, `1` when any failed for another reason.
  Ctrl-C stops the running renders and exits `130`.

## Library (Node)

`runShader()` starts a fresh child process for each photo. It runs the
script in isolated-vm and keeps native decoding, drawing and encoding in
that child. A crash rejects the job with `ERROR`, its message ending with
the end of the renderer's stderr. The next render starts clean.

```ts
import { readFile } from "node:fs/promises";
import { runShader } from "@partoska/p6a-shader";

const result = await runShader({
  image: photoBuffer,
  code,
  seed: mediaId,                       // same photo, same result
  fonts: { Inter: "/fonts/Inter-Regular.ttf" },
  stickers: { heart: await readFile("/stickers/heart.png") },
  metadata: { includeLocation: true, extra: { event: "Summer party" } },
  output: { format: "jpeg", quality: 90, exif: true },
  limits: { maxDim: 4096, timeoutMs: 15000 },
});
// result: { image, api, mime, width, height, meta, logs, stats }
```

Both `import` and `require()` work. If you bundle a server, keep
`@partoska/p6a-shader` external so Node can find `dist/renderer.js`
and the native dependencies. Failures reject with a `ScriptError` carrying
`code`, `message`, `line`, `column`, `logs` and optional `stats`.
`toJSON()` gives the CLI's JSON.

- **Assets.** Give each font family a path or an array of paths for multiple
  weights. Stickers are encoded image buffers. The renderer loads these
  assets for this job only. The generic families `sans-serif`, `serif` and
  `monospace` are always available. Existing calls to `registerFont()` and
  `loadStickers()` still work and load native code in the calling process.
  Omitting `fonts` uses registered paths, so keep those files available.
  Pass `fonts: {}` to use only the generic families.
- **Concurrency.** `runShader()` queues jobs with the same default as the
  folder CLI, one per core and at most one per 2.5 GB. Limit the number of
  photos you submit at once because queued jobs retain their inputs.
- **Response size.** The supervisor accepts up to 320 MiB of encoded
  image data and 1 MiB of JSON per job. It shortens error messages beyond
  65,536 characters. Keep these bounds in mind if you raise the image or
  logging limits.
- **Timing.** `limits.timeoutMs` defaults to 15 seconds. The supervisor
  starts its timer when the child starts, after queueing. It kills the
  child after `timeoutMs + 15000` ms and reports `TIMEOUT`. This includes
  startup, asset loading, drawing and encoding. `stats.totalMs` measures
  work inside the renderer. See [Running untrusted scripts](#running-untrusted-scripts).

### Direct execution

Use `runShaderDirect(job)` or `p6a-shader --direct` for trusted work or
when you already supervise one disposable process per photo. They run the
same script sandbox and drawing checks in the caller's process. That saves
process startup but exposes the caller to native crashes, process-wide font
registration and a stuck drawing call. There is no parent timer in this
mode. Start the library with `node --no-node-snapshot app.js`. The CLI
supplies the flag itself, also when started as `node cli.js` (it becomes
itself again with the flag, in the same process; on Windows, start it as
`node --no-node-snapshot cli.js`). `--direct` works for one photo and
`--check`.
Folders always use a supervised process per photo.

### Checking source

`check(code)` validates a script without running it: it must parse and have
the right shape. It returns `{ ok, api, code, message, line, column }`, where
`api` is the version the script imports. Call it when a script is saved, and
store `api` with it. In Node, `@partoska/p6a-shader/check` loads just the
checker without loading native modules. Browser editors can import
`check` directly from `@partoska/p6a-shader-browser`.

## Browser

```bash
npm install @partoska/p6a-shader-browser
```

Import the renderer in the host application. Pass it the shader's source
text, including its original `@partoska/p6a-shader/v1` import. The renderer
handles that import inside the sandbox. The Worker is embedded in the ES
module, so there is no separate Worker URL to configure.

```ts
import { renderShader } from "@partoska/p6a-shader-browser";

export async function preview(image: Blob, code: string) {
  const { blob } = await renderShader({
    image,
    code,
    seed: "preview",
    limits: { timeoutMs: 5000 },
  });
  return blob;
}
```

The [browser quick start](packages/browser/README.md) includes a complete
shader. The longest side defaults to 1024 px. Supply `meta` yourself for
looks that use EXIF, `fonts` as an array of `{ family, data }` and `stickers`
as a map of names to Blobs or ImageBitmaps. Each call starts a Worker and
terminates it at `timeoutMs`. Both runtimes use the same `ScriptError` codes.

> [!IMPORTANT]
> A Worker shares its page's origin, so run `renderShader` inside a
> sandboxed frame. The Worker alone is not a sandbox.

- `<iframe sandbox="allow-scripts">` with no `allow-same-origin`, so the
  frame has an opaque origin: no cookies, storage or same-origin requests.
- Serve the frame with a CSP like
  `default-src 'none'; script-src <origin of browser.mjs> 'unsafe-eval' blob:; worker-src blob:; img-src blob: data:`
  (no `connect-src`: the script cannot fetch anything).
- Talk to the frame with `postMessage`; images go both ways as Blobs.

Inside the Worker, network and messaging globals (`fetch`,
`XMLHttpRequest`, `WebSocket`, `importScripts`, `postMessage`, `indexedDB`...)
are removed before the script runs. [`demo/`](demo/) has a working frame:
`npm run demo`, then open <http://localhost:3099/demo/>.

**Differences from the server.** The browser draws with its own canvas, so
text and anti-aliasing can differ slightly. Where `ctx.filter` is not
supported (Safari), p6a-shader draws filters in JavaScript, which is close
but slower; `warnings` says so. Fonts are loaded with `FontFace` in the
Worker.

## Running untrusted scripts

p6a-shader is made for scripts you did not write, but it is one layer of
defense, not all of it. This is what it does, what it doesn't, and how we
recommend deploying it.

**What the sandbox does.** By default the CLI and `runShader()` start a
disposable renderer for every photo, including each `--check` trial. In
that process a script runs in its own
[isolated-vm](https://github.com/laverdet/isolated-vm) isolate, a separate
V8 heap with nothing in it but the prelude: no `require`, `process`, file
system, network or timers. Its drawing calls are recorded inside the
isolate, and each one is checked (allowlists, types, ranges, a cost budget)
before the host draws it with Skia. Only JSON and copied buffers cross the
boundary. In the browser the same prelude and checks run in a Worker whose
network and messaging globals are removed, inside the sandboxed frame
described above.

**What the limits are, exactly:**

| | Server (Node) | Browser |
|---|---|---|
| Time | The script's own code is stopped at the limit by isolated-vm. Drawing is checked between calls, so a run can overrun by its slowest call (about 3.5 s on 64 MP). Decoding counts against that budget. Encoding follows the last check. By default a parent also kills the renderer with `SIGKILL` after the budget plus 15 s. Direct mode skips this outer timer. | Hard: the Worker is terminated at the limit. |
| Memory | isolated-vm's heap limit, which is approximate: V8 enforces it as it allocates and collects garbage, so a script can go somewhat over before it fails with `MEMORY`. The photo, the canvases, Skia and sharp live outside it and are bounded by the image limits instead. In our measurements a single renderer peaked at 0.4–0.65 GB of memory for a 12 MP photo and 1.1–2.3 GB for 48 MP. | Not limited by p6a-shader. The browser's own limits apply, and a script that exhausts them crashes the Worker, the frame or, in some browsers, the page. |
| Drawing | Operations, path segments, pixel reads and writes, text length, font size, blur, shadow and filter rules, output size: the same checks in both runtimes ([SCRIPT_API.md](SCRIPT_API.md#limits-defaults-the-app-may-change-them)). | |

**What it doesn't promise.**

- A renderer inherits the operating system permissions of the parent.
  A V8 or native library bug could grant access to files or network
  resources available to that user. The child receives a small set of
  environment variables and runs under the same OS account.
- Photos and drawing calls reach sharp (libvips), Skia and the browser's
  canvas. p6a-shader limits what reaches them, but a bug in one of them is
  not something the sandbox can contain.
- p6a-shader has **not been independently audited yet**. Reports are very
  welcome: see [SECURITY.md](SECURITY.md).

**On the server, we recommend:**

- **Keep supervision enabled.** Leave the parent free to run its timer.
  When using direct mode, provide your own disposable process and kill it
  if it exceeds the budget plus an allowance for startup and image I/O.
- **A memory cap outside Node**: a container or cgroup limit sized for your
  photos, about 3 GB for 48 MP originals. `--max-dim` makes jobs smaller
  and cheaper.
- **No network, little privilege**: no network access for the process, an
  unprivileged user, a read-only file system apart from the job's own files,
  and only the fonts and stickers you mean to offer.
- **Bounded inputs**: cap the upload size before a photo reaches the
  renderer, keep `maxInputPixels` (120 MP by default) and the 64 KB script
  limit, and treat a killed or crashed render as a failure, not as a
  reason to retry in a loop.

Memory, network and privilege controls belong to the deployment. A
container's memory limit covers the parent and every concurrent renderer.
Reduce `--jobs` or limit submissions for photos above 48 MP.

For example, with a container image that has Node 26 and p6a-shader
installed:

```bash
docker run --rm --network none --read-only --memory 3g --pids-limit 256 \
  --user 1000:1000 -v "$PWD/job:/job" your-image-with-p6a-shader \
  timeout -s KILL 30 p6a-shader --script /job/look.ts /job/in.jpg /job/out.jpg
```

**In the browser**, render only inside a sandboxed, opaque-origin frame
with a strict CSP (see [Browser](#browser)); [`demo/`](demo/) is a working
reference to start from. Never call `renderShader` with an untrusted script
from your page itself.

## Agent skill

An agent skill teaches AI coding agents to write, check and render
p6a-shader scripts: the script shape, the API, the limits, and the
[check, preview and fix loop](#writing-scripts-with-an-ai-agent) above,
looking at the result before calling it done. Its source is in
[`skills/p6a-shader/`](skills/p6a-shader/SKILL.md). Install it into your
agent (Claude Code, Codex, Cursor, and others) with:

```bash
npx skills add partoska/p6a-shader
```

Then ask for something like *"a 90s disposable-camera look with an orange
date stamp"*. Every release also ships `p6a-shader_<version>_skill.zip`,
which can be uploaded as a custom skill.

## Development

```bash
git clone https://github.com/partoska/p6a-shader && cd p6a-shader
npm install
npm test           # builds dist/, then runs the Node, CLI and browser suites
npm run test:package  # installs and tests each package in an empty project
npm run pack:all      # builds both npm tarballs in pack/
npm run test:large    # every example on a 48 MP photo
npm run typecheck  # sources, and the example scripts against types/v1.d.ts
npm run lint       # Biome: format and lint
npm run demo       # browser demo on http://localhost:3099/demo/
```

The presets in [`presets/`](presets/) and the example scripts in
[`test/scripts/`](test/scripts/) are TypeScript (one stays plain
JavaScript to keep us honest), type-checked against
`types/v1.d.ts` and run by both runners, whose pixels are compared. Tests use
DejaVu fonts standing in for the families the examples name, and need no
binary fixtures. The renders land in `out/` for a look.

## Contributing

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Found a
way out of the sandbox? Please don't open an issue; follow
[SECURITY.md](SECURITY.md) instead, and we will be very grateful.

## License

This project is licensed under the [MIT License](LICENSE). The browser
build bundles acorn, sucrase and their dependencies. Their notices ship
alongside `browser.mjs` as `THIRD_PARTY_LICENSES.txt` in the browser package.

## Contact

Project website: <https://www.partoska.com>. You can contact the author(s)
via email at ask <at> partoska.com.

## Copyright

Copyright (C) 2026 Fabrika Charvat s.r.o. All rights reserved.
Developed by Partoska Laboratory team, &lt;<https://lab.partoska.com>&gt;
