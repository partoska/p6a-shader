/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Serves the repository for the browser demo: `npm run demo`, then open
// http://localhost:3099/demo/. frame.html gets the CSP a preview frame needs;
// everything gets CORS, because the sandboxed frame has an opaque origin.

import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT || 3099);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".ts": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

// What the preview frame may do: run its module, eval (the script), start
// blob: workers, show blob: images. No network, no frames, no forms.
export const FRAME_CSP = [
  "default-src 'none'",
  "script-src http://localhost:* 'unsafe-eval' blob:",
  "worker-src blob:",
  "img-src blob: data:",
  "style-src 'unsafe-inline'",
].join("; ");

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  if (!path.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (statSync(path).isDirectory()) {
      path = join(path, "index.html");
    }
    statSync(path);
  } catch {
    res.writeHead(404).end("not found");
    return;
  }
  const headers = {
    "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  };
  if (path.endsWith("frame.html")) {
    headers["Content-Security-Policy"] = FRAME_CSP;
  }
  if (path.endsWith("direct.html")) {
    // The frame's policy, plus fetching the fixtures and the stylesheet.
    headers["Content-Security-Policy"] = FRAME_CSP.replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'; connect-src 'self'",
    );
  }
  res.writeHead(200, headers);
  createReadStream(path).pipe(res);
}).listen(PORT, () => {
  console.log(`p6a-shader demo: http://localhost:${PORT}/demo/`);
});
