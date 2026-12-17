/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// "@partoska/p6a-shader/v1" outside the sandbox: lets a script be imported
// as a module (e.g. by a bundler or a test). In the sandbox the runner
// removes the import and the prelude provides defineShader instead. The
// types are in types/v1.d.ts.

export const defineShader = <T>(definition: T): T => definition;
