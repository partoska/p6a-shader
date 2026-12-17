/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Install each package into its own empty project, outside the checkout.
// CI supplies the actual release tarballs. Local tests pack the current build.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before } from "node:test";

export const ROOT = resolve(import.meta.dirname, "../..");
export const TSC = join(ROOT, "node_modules", ".bin", "tsc");
const rootPkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

export const consumer = (kind: "node" | "browser") => {
  const browser = kind === "browser";
  const name = browser
    ? "@partoska/p6a-shader-browser"
    : "@partoska/p6a-shader";
  const dir = mkdtempSync(join(tmpdir(), "p6a-shader-package-"));
  const pkgDir = join(dir, "node_modules", name);
  after(() => rmSync(dir, { recursive: true, force: true }));

  // The first fenced block of `lang` after `heading` in the README.
  const readmeBlock = (heading: string, lang: string): string => {
    const readme = readFileSync(join(pkgDir, "README.md"), "utf8");
    const at = readme.indexOf(`\n${heading}\n`);
    assert.ok(at >= 0, `README has no "${heading}"`);
    const m = readme
      .slice(at)
      .match(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``));
    assert.ok(m, `README has no ${lang} block after "${heading}"`);
    return m[1];
  };

  const write = (name: string, text: string | Buffer) => {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };

  const run = (cmd: string, args: string[]) => {
    const r = spawnSync(cmd, args, { cwd: dir, encoding: "utf8" });
    assert.equal(
      r.status,
      0,
      `${cmd} ${args.join(" ")}\n${r.stdout}\n${r.stderr}`,
    );
    return r.stdout;
  };

  before(() => {
    const supplied = browser
      ? process.env.P6A_BROWSER_TARBALL
      : process.env.P6A_TARBALL;
    let tarball: string;
    if (supplied) {
      tarball = resolve(supplied);
    } else {
      const out = execFileSync(
        "npm",
        ["pack", "--json", "--pack-destination", dir],
        {
          cwd: browser ? join(ROOT, "dist/browser-package") : ROOT,
          encoding: "utf8",
        },
      );
      tarball = join(dir, JSON.parse(out)[0].filename);
    }
    write("package.json", JSON.stringify({ name: "consumer", private: true }));
    run("npm", [
      "install",
      "--no-audit",
      "--no-fund",
      ...(browser ? ["--offline", "--ignore-scripts"] : ["--prefer-offline"]),
      tarball,
    ]);

    const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    assert.equal(pkg.name, name);
    assert.equal(pkg.version, rootPkg.version);
    type Entry = string | { [key: string]: Entry };
    const verify = (entry: Entry) => {
      if (typeof entry === "string") {
        assert.ok(
          existsSync(join(pkgDir, entry)),
          `${name} is missing ${entry}`,
        );
      } else {
        for (const value of Object.values(entry)) {
          verify(value);
        }
      }
    };
    for (const entry of [pkg.main, pkg.types, pkg.exports, pkg.bin ?? {}]) {
      verify(entry);
    }
  });

  return { dir, pkgDir, name, readmeBlock, run, write };
};
