/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The browser runner's parts, built for Node so the tests can drive them with
// node:vm and @napi-rs/canvas. Not a public entry point.

export { locate } from "../core/errors";
export { DEFAULT_LIMITS } from "../core/limits";
export { normalizeMeta } from "../core/meta";
export { applyFilter, supportsFilter, withFilterFallback } from "./filter";
export { runInScope } from "./scope";
