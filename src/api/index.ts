/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The versions of the script API. A script is written against one; a breaking
// change (e.g. a new edit() signature) is a new version, and the old ones keep
// working.

import { ScriptError } from "../core/errors";
import { EDIT_V1, PRELUDE_V1, SIZE_V1 } from "./v1/prelude";

export interface ScriptApi {
  prelude: string;
  // Expression: size() as JSON, or "" when the script has none. With a
  // width and height, for the photo shrunk to that size (see core/size).
  size: (width?: number, height?: number) => string;
  // Statements: set up ctx, run edit(), send the last operations.
  edit: (width: number, height: number) => string;
}

const APIS: Record<number, ScriptApi> = {
  1: { prelude: PRELUDE_V1, size: SIZE_V1, edit: EDIT_V1 },
};

export const SUPPORTED_APIS: readonly number[] = Object.keys(APIS).map(Number);

export const LATEST_API: number = Math.max(...SUPPORTED_APIS);

export const getApi = (version: number): ScriptApi => {
  const api = Number.isInteger(version) ? APIS[version] : undefined;
  if (!api) {
    throw new ScriptError(
      "INVALID_SCRIPT",
      `Unsupported script API version ${String(version)}; supported: ${SUPPORTED_APIS.join(", ")}`,
    );
  }
  return api;
};
