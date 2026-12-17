# @partoska/p6a-shader-browser

Preview a photo effect in the browser, then run the same shader on a folder
of originals with the [Node CLI](https://github.com/partoska/p6a-shader#quick-start).
[Try the editor and eleven looks](https://www.partoska.com/en/features/photo-looks).

```bash
npm install @partoska/p6a-shader-browser
```

The package is a self-contained ES module with an embedded Worker, TypeScript
declarations and 17 presets. It has zero npm dependencies. The browser needs
Web Workers and OffscreenCanvas.

## Preview a photo

Run this example with a trusted shader. Pass the original script text to the
renderer so it can validate the import and report errors on the original lines.

```ts
import { check, renderShader } from "@partoska/p6a-shader-browser";

const code = `
import { defineShader } from "@partoska/p6a-shader/v1";
export default defineShader({
  edit(ctx, { image }) {
    ctx.filter = "grayscale(100%)";
    ctx.drawImage(image, 0, 0);
  },
});
`;

export async function preview(photo: Blob) {
  const result = check(code);
  if (!result.ok) throw new Error(result.message ?? "Invalid shader");
  const { blob } = await renderShader({ image: photo, code, seed: "preview" });
  return blob;
}
```

Each render runs in a fresh Worker. The default preview is at most 1024 px
on its longest side. Supply metadata through `meta` if a look needs it.
The browser does not extract EXIF. Fonts and antialiasing can differ from Node.

## Running other people's scripts

Run the renderer inside an opaque-origin `<iframe sandbox="allow-scripts">`
with a restrictive Content Security Policy. A Worker alone shares its
creator's origin. Pass photos and results as Blobs through `postMessage`.
See the [integration guide](https://github.com/partoska/p6a-shader#browser)
and [working demo](https://github.com/partoska/p6a-shader/tree/main/demo).

## Writing shaders

The host imports `renderShader` from `@partoska/p6a-shader-browser`.
Every shader imports `defineShader` from `@partoska/p6a-shader/v1`.
The renderer resolves that import inside the sandbox, so the browser
package alone can render shader text.

The package includes `presets/*.ts`, `SCRIPT_API.md`, `types/v1.d.ts` and
`THIRD_PARTY_LICENSES.txt`. When self-hosting `browser.mjs`, include the
third-party notices and `LICENSE` alongside it.
