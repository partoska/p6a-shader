/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Three builds:
// - node:    dist/index.js (library), dist/cli.js (p6a-shader), dist/check.js,
//            dist/renderer.js (one job), and ES module entries for index and check (index.mjs, check.mjs).
//            Dependencies stay external: the native ones (isolated-vm, sharp,
//            @napi-rs/canvas) cannot be bundled, and npm installs the rest.
// - worker:  dist/worker.js, the browser sandbox, self-contained.
// - browser: dist/browser.mjs, embeds the worker as text.

const fs = require("node:fs");
const path = require("node:path");
const { BannerPlugin, DefinePlugin } = require("webpack");
const nodeExternals = require("webpack-node-externals");

const { version } = require("./package.json");

const dist = path.resolve(__dirname, "dist");
const presets = path.resolve(__dirname, "presets");

const ts = {
  test: /\.ts$/,
  loader: "esbuild-loader",
  options: { target: "es2023" },
};

const common = {
  resolve: { extensions: [".ts", ".js"] },
  devtool: false,
  optimization: { minimize: false },
  performance: { hints: false },
};

// The node build is CommonJS, whose exports Node cannot name for an ES
// module import. For each public entry this writes an ES module (.mjs) that
// re-exports the CommonJS one, names taken from what webpack saw the entry
// export, and its types (.d.mts). Both formats share one module instance,
// so fonts registered through one are seen by the other.
class EsmEntries {
  constructor(entries) {
    this.entries = entries;
  }

  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap("EsmEntries", (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: "EsmEntries",
          stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          for (const [name, types] of Object.entries(this.entries)) {
            const entry = compilation.entries.get(name);
            const module = compilation.moduleGraph.getModule(
              entry.dependencies[0],
            );
            const names = compilation.moduleGraph
              .getExportsInfo(module)
              .getProvidedExports();
            if (!Array.isArray(names) || names.length === 0) {
              throw new Error(
                `EsmEntries: no static exports found for ${name}`,
              );
            }
            const list = [...names].sort().join(", ");
            compilation.emitAsset(
              `${name}.mjs`,
              new sources.RawSource(
                `import m from "./${name}.js";\n\n` +
                  `export const { ${list} } = m;\nexport default m;\n`,
              ),
            );
            compilation.emitAsset(
              `${name}.d.mts`,
              new sources.RawSource(
                `export * from "./types/${types}.js";\n` +
                  `declare const m: typeof import("./types/${types}.js");\n` +
                  `export default m;\n`,
              ),
            );
          }
        },
      );
    });
  }
}

// The worker and browser builds bundle third-party code (acorn, sucrase and
// what they use), whose licenses must travel with it. This collects every
// npm package a bundle's modules come from, and the browser build (which
// runs after the worker's) writes their licenses and notices to
// dist/THIRD_PARTY_LICENSES.txt. The node builds bundle none: npm installs
// their dependencies, licenses included.
const bundledPackages = new Map();

class ThirdPartyLicenses {
  constructor({ emit }) {
    this.emit = emit;
  }

  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap("ThirdPartyLicenses", (compilation) => {
      compilation.hooks.succeedModule.tap("ThirdPartyLicenses", (module) => {
        const root = packageRoot(module.resource);
        if (root) {
          bundledPackages.set(root, readPackage(root));
        }
      });
      if (!this.emit) {
        return;
      }
      compilation.hooks.processAssets.tap(
        {
          name: "ThirdPartyLicenses",
          stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          const pkgs = [...bundledPackages.values()].sort((a, b) =>
            a.name.localeCompare(b.name),
          );
          const text = [
            "Third-party software bundled in browser.mjs and its embedded Worker",
            "of @partoska/p6a-shader-browser, with its licenses and notices.",
            "",
            ...pkgs.map((p) =>
              [
                "=".repeat(78),
                `${p.name}@${p.version} (${p.license})`,
                p.homepage,
                "=".repeat(78),
                "",
                p.licenseText,
                ...(p.noticeText
                  ? ["", "--- NOTICE ---", "", p.noticeText]
                  : []),
                "",
              ].join("\n"),
            ),
          ].join("\n");
          compilation.emitAsset(
            "THIRD_PARTY_LICENSES.txt",
            new sources.RawSource(text),
          );
        },
      );
    });
  }
}

// The npm package a file belongs to: the directory under its last
// node_modules/ (node_modules/@scope/name or node_modules/name).
const packageRoot = (file) => {
  if (!file) {
    return null;
  }
  const m = file.match(
    /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/,
  );
  return m ? m[1] : null;
};

const readPackage = (root) => {
  const pkg = require(path.join(root, "package.json"));
  const files = fs.readdirSync(root);
  const read = (re) => {
    const f = files.find((n) => re.test(n));
    return f ? fs.readFileSync(path.join(root, f), "utf8").trim() : null;
  };
  const licenseText = read(/^licen[cs]e(\.(md|txt))?$/i);
  if (!licenseText) {
    throw new Error(`ThirdPartyLicenses: no license file in ${root}`);
  }
  return {
    name: pkg.name,
    version: pkg.version,
    license: typeof pkg.license === "string" ? pkg.license : "see below",
    homepage:
      pkg.homepage ??
      (typeof pkg.repository === "string"
        ? pkg.repository
        : pkg.repository?.url) ??
      "",
    licenseText,
    noticeText: read(/^notice(\.(md|txt))?$/i),
  };
};

const node = {
  ...common,
  name: "node",
  target: "node24",
  entry: {
    index: "./src/node/index.ts",
    cli: "./src/node/cli.ts",
    renderer: "./src/node/renderer.ts",
    check: "./src/core/check.ts",
    "internal-scope": "./src/browser/internal.ts",
  },
  output: {
    path: dist,
    filename: "[name].js",
    library: { type: "commonjs2" },
  },
  externals: [nodeExternals()],
  externalsPresets: { node: true },
  module: {
    rules: [
      { ...ts, exclude: presets },
      // presets/*.ts go into the CLI as text (src/node/presets.ts).
      { test: /\.ts$/, include: presets, type: "asset/source" },
    ],
  },
  plugins: [
    new EsmEntries({ index: "node/index", check: "core/check" }),
    new DefinePlugin({ __VERSION__: JSON.stringify(version) }),
    new BannerPlugin({
      banner: "#!/usr/bin/env -S node --no-node-snapshot",
      raw: true,
      entryOnly: true,
      include: /^cli\.js$/,
    }),
  ],
};

const worker = {
  ...common,
  name: "worker",
  target: "webworker",
  entry: { worker: "./src/browser/worker.ts" },
  output: { path: dist, filename: "[name].js", iife: true },
  module: { rules: [ts] },
  plugins: [new ThirdPartyLicenses({ emit: false })],
  optimization: { minimize: true },
};

const browser = {
  ...common,
  name: "browser",
  // The ESM package's public declarations use explicit .js specifiers so
  // they resolve in both NodeNext and bundler projects.
  resolve: { ...common.resolve, extensionAlias: { ".js": [".js", ".ts"] } },
  dependencies: ["worker"],
  target: "web",
  optimization: { minimize: true },
  entry: { browser: "./src/browser/index.ts" },
  experiments: { outputModule: true },
  output: {
    path: dist,
    filename: "[name].mjs",
    library: { type: "module" },
  },
  module: {
    rules: [ts, { resourceQuery: /source/, type: "asset/source" }],
  },
  plugins: [new ThirdPartyLicenses({ emit: true })],
};

// "@partoska/p6a-shader/v1" outside the sandbox: an ES module, so scripts
// (which are modules) can import defineShader by name.
const v1 = {
  name: "v1",
  target: "es2023",
  optimization: { minimize: false },
  entry: { v1: "./src/v1.ts" },
  experiments: { outputModule: true },
  output: {
    path: dist,
    filename: "[name].mjs",
    library: { type: "module" },
  },
  module: { rules: [ts] },
};

module.exports = [node, worker, browser, v1];
