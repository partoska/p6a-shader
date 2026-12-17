/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// frame.html: the preview frame. The page posts {id, job}; the frame answers
// {id, ok, result | error}. It is a file, not an inline script, because the
// frame's CSP allows no inline scripts.

import { renderShader } from "http://localhost:3099/dist/browser.mjs";

window.addEventListener("message", async (event) => {
  if (event.source !== window.parent) {
    return;
  }
  const { id, job } = event.data ?? {};
  try {
    const result = await renderShader(job);
    window.parent.postMessage({ id, ok: true, result }, "*");
  } catch (e) {
    window.parent.postMessage(
      {
        id,
        ok: false,
        error: {
          code: e.code ?? "ERROR",
          message: String(e.message ?? e),
          line: e.line ?? null,
          logs: e.logs ?? [],
        },
      },
      "*",
    );
  }
});
window.parent.postMessage({ ready: true }, "*");
