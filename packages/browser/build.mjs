/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Stage a standalone npm package after webpack and tsc. browser.mjs already
// embeds the Worker and all its dependencies. Keep the package root usable
// as a directory of static assets as well as an ESM import.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pkg from "../../package.json" with { type: "json" };

const root = resolve(import.meta.dirname, "../..");
const out = join(root, "dist/browser-package");
mkdirSync(out);
const copy = (from, to = from) =>
  cpSync(join(root, from), join(out, to), { recursive: true });

copy("packages/browser/README.md", "README.md");
copy("LICENSE");
copy("SCRIPT_API.md");
copy("presets");
copy("dist/browser.mjs", "browser.mjs");
copy("dist/THIRD_PARTY_LICENSES.txt", "THIRD_PARTY_LICENSES.txt");
for (const name of [
  "browser/index",
  "api/index",
  "core/check",
  "core/errors",
  "core/limits",
  "core/meta",
]) {
  copy(`dist/types/${name}.d.ts`, `types/${name}.d.ts`);
}

// Both packages expose the same script API modules, including older versions.
const scripts = {};
for (const [key, entry] of Object.entries(pkg.exports)) {
  if (/^\.\/v\d+$/.test(key)) {
    const target = entry.default.replace("./dist/", "./");
    copy(entry.types);
    copy(entry.default, target);
    scripts[key] = { types: entry.types, default: target };
  }
}

const browser = {
  types: "./types/browser/index.d.ts",
  default: "./browser.mjs",
};
const manifest = {
  name: "@partoska/p6a-shader-browser",
  version: pkg.version,
  description:
    "Preview p6a-shader photo effects in the browser with Web Workers and OffscreenCanvas. Includes TypeScript types and presets.",
  license: pkg.license,
  author: pkg.author,
  homepage: pkg.homepage,
  repository: pkg.repository,
  bugs: pkg.bugs,
  keywords: [...pkg.keywords, "browser", "offscreenCanvas"],
  type: "module",
  main: browser.default,
  types: browser.types,
  exports: {
    ".": browser,
    ...scripts,
    "./package.json": "./package.json",
  },
  publishConfig: pkg.publishConfig,
};
writeFileSync(
  join(out, "package.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
