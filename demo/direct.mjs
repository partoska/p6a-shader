/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// direct.html: the demo cases with renderShader() called directly.

import { runDemo } from "/demo/app.mjs";
import { renderShader } from "/dist/browser.mjs";

await runDemo(async (job) => {
  try {
    return { ok: true, result: await renderShader(job) };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: e.code ?? "ERROR",
        message: String(e.message ?? e),
        line: e.line ?? null,
        logs: e.logs ?? [],
      },
    };
  }
});
