/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// check(): is this a script worth saving? It strips the types, parses the
// code and checks its shape (see compile.ts); it never runs it, so an app
// server can call it on untrusted code. It also says which script API
// version the script imports. It has no native dependencies
// (import "@partoska/p6a-shader/check").

import { compile } from "./compile";
import { ScriptError } from "./errors";
import { DEFAULT_LIMITS } from "./limits";

export interface CheckOptions {
  maxCodeBytes?: number;
}

export interface CheckResult {
  ok: boolean;
  // The script API version the script imports; null when ok is false.
  api: number | null;
  // Set when ok is false.
  code: "INVALID_SCRIPT" | null;
  message: string | null;
  line: number | null;
  column: number | null;
}

export const check = (
  code: unknown,
  options: CheckOptions = {},
): CheckResult => {
  try {
    const { api } = compile(
      code,
      options.maxCodeBytes ?? DEFAULT_LIMITS.maxCodeBytes,
    );
    return {
      ok: true,
      api,
      code: null,
      message: null,
      line: null,
      column: null,
    };
  } catch (e) {
    const err =
      e instanceof ScriptError
        ? e
        : new ScriptError("INVALID_SCRIPT", String((e as Error)?.message));
    return {
      ok: false,
      api: null,
      code: "INVALID_SCRIPT",
      message: err.message,
      line: err.line ?? null,
      column: err.column ?? null,
    };
  }
};
