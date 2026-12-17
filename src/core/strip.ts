/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Scripts are TypeScript. Plain JavaScript is valid input too. The types are
// only removed, never checked: a type error does not fail a run, only a
// runtime error does. Sucrase keeps every line where it was, so error lines
// still point at the user's code.

import { transform } from "sucrase";

import { ScriptError } from "./errors";

export const stripTypes = (code: string): string => {
  try {
    return transform(code, {
      transforms: ["typescript"],
      disableESTransforms: true,
    }).code;
  } catch (e) {
    const err = e as Error & { loc?: { line?: unknown; column?: unknown } };
    const line = Number(err.loc?.line);
    const column = Number(err.loc?.column);
    throw new ScriptError(
      "INVALID_SCRIPT",
      String(err.message ?? e).replace(/\s*\(\d+:\d+\)\s*$/, ""),
      Number.isInteger(line) && Number.isInteger(column)
        ? { line, column }
        : {},
    );
  }
};
