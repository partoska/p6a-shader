/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { consumer, ROOT, TSC } from "./consumer.mts";

const strict = [
  "--strict",
  "--noEmit",
  "--target",
  "es2023",
  "--lib",
  "es2023,dom",
];

describe("browser-only installation", () => {
  const { dir, pkgDir, name, readmeBlock, run, write } = consumer("browser");
  const read = (file: string) => readFileSync(join(pkgDir, file), "utf8");

  test("installs offline without native modules or transitive packages", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.exports["."].default, "./browser.mjs");
    assert.equal(pkg.exports["./browser"], undefined);
    for (const key of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "scripts",
      "bin",
      "engines",
    ]) {
      assert.equal(pkg[key], undefined, key);
    }
    assert.equal(existsSync(join(pkgDir, "types/node")), false);
    assert.equal(
      existsSync(join(pkgDir, "types/browser/internal.d.ts")),
      false,
    );
    const lock = JSON.parse(
      readFileSync(join(dir, "package-lock.json"), "utf8"),
    );
    assert.deepEqual(Object.keys(lock.packages), ["", `node_modules/${name}`]);
  });

  test("exports the renderer, checker and script API and checks all shared presets", () => {
    const presets = readdirSync(join(ROOT, "presets")).sort();
    assert.deepEqual(readdirSync(join(pkgDir, "presets")).sort(), presets);
    for (const path of [
      "SCRIPT_API.md",
      "types/v1.d.ts",
      "LICENSE",
      ...presets.map((p) => `presets/${p}`),
    ]) {
      assert.equal(read(path), readFileSync(join(ROOT, path), "utf8"), path);
    }
    write(
      "preview.mjs",
      `import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check, renderShader, SUPPORTED_APIS } from "${name}";
import { defineShader } from "${name}/v1";
assert.equal(typeof renderShader, "function");
assert.equal(typeof defineShader, "function");
assert.ok(SUPPORTED_APIS.includes(1));
assert.equal(check("invalid").ok, false);
for (const file of ${JSON.stringify(presets)}) {
  const code = readFileSync(new URL("./presets/" + file, import.meta.resolve("${name}/package.json")), "utf8");
  const result = check(code);
  assert.ok(result.ok, file + ": " + result.message);
  assert.equal(result.api, 1);
}
`,
    );
    run(process.execPath, ["preview.mjs"]);
  });

  test("browser README typechecks without Node types in bundler and NodeNext projects", () => {
    write("preview.mts", readmeBlock("## Preview a photo", "ts"));
    run(TSC, [
      ...strict,
      "--module",
      "esnext",
      "--moduleResolution",
      "bundler",
      "preview.mts",
    ]);
    run(TSC, [...strict, "--module", "nodenext", "preview.mts"]);
  });

  test("ships the embedded Worker's third-party license notices", () => {
    const text = read("THIRD_PARTY_LICENSES.txt");
    for (const name of ["acorn@", "sucrase@", "ts-interface-checker@"]) {
      assert.match(text, new RegExp(`^${name}\\S+ \\(`, "m"));
    }
    assert.match(text, /Apache License/);
  });
});
