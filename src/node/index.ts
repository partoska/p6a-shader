/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

export { LATEST_API, SUPPORTED_APIS } from "../api";
export { type CheckResult, check } from "../core/check";
export {
  type ErrorCode,
  type LogLine,
  SCRIPT_FAULTS,
  ScriptError,
  type Stats,
} from "../core/errors";
export { DEFAULT_LIMITS, type Limits } from "../core/limits";
export type { Meta } from "../core/meta";
export {
  loadStickers,
  registeredFonts,
  registerFont,
  type Sticker,
} from "./assets";
export type { OutputFormat, ShaderJob, ShaderResult } from "./run";
export { runShader, runShaderDirect } from "./supervisor";
