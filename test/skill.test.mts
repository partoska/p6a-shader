/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The skill in skills/p6a-shader: its copies of the script API and the types
// must match the package's, and its examples must run with no fonts
// registered (they use only sans-serif, serif and monospace).

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import shader from "../dist/index.js";
import * as fx from "./fixtures.mts";

const { runShader, check } = shader;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = join(ROOT, "skills", "p6a-shader");
const read = (...path: string[]) => readFileSync(join(...path), "utf8");

describe("skill", () => {
  test("has the package's script API, with its own link to the types", () => {
    assert.equal(
      read(SKILL, "references", "script-api.md"),
      read(ROOT, "SCRIPT_API.md").replace(
        "[`types/v1.d.ts`](types/v1.d.ts)",
        "[`v1.d.ts`](v1.d.ts)",
      ),
    );
  });

  test("has the package's types", () => {
    assert.equal(
      read(SKILL, "references", "v1.d.ts"),
      read(ROOT, "types", "v1.d.ts"),
    );
  });

  const examples = join(SKILL, "references", "examples");
  for (const name of readdirSync(examples)) {
    test(`example ${name} runs without registered fonts`, async () => {
      const code = read(examples, name);
      assert.ok(check(code).ok, name);
      assert.doesNotMatch(code, /px (?!sans-serif|serif|monospace)[A-Z]/);
      const result = await runShader({
        image: await fx.exifJpeg(),
        code,
        metadata: { extra: { event: "Summer party", place: "Prague" } },
      });
      assert.ok(result.width > 0 && result.height > 0);
    });
  }
});
