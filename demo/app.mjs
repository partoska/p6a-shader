/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The demo cases. `render(job)` resolves {ok: true, result} or
// {ok: false, error}: through the sandboxed frame (index.html) or directly
// (direct.html).

export const runDemo = async (render) => {
  const grid = document.getElementById("grid");
  const status = document.getElementById("status");
  // A synthetic photo: sky, sun, hills.
  const photo = async () => {
    const c = new OffscreenCanvas(1200, 800);
    const x = c.getContext("2d");
    const sky = x.createLinearGradient(0, 0, 0, 520);
    sky.addColorStop(0, "#3a6ea5");
    sky.addColorStop(1, "#f4c27a");
    x.fillStyle = sky;
    x.fillRect(0, 0, 1200, 800);
    x.fillStyle = "#fff1c1";
    x.beginPath();
    x.arc(840, 336, 72, 0, Math.PI * 2);
    x.fill();
    for (const [y0, amp, color, ph] of [
      [496, 40, "#5b7d4a", 0],
      [576, 32, "#3f5e35", 2],
      [672, 24, "#2c4427", 4],
    ]) {
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(0, 800);
      for (let i = 0; i <= 1200; i += 10) {
        x.lineTo(i, y0 + Math.sin((i / 1200) * 6 + ph) * amp);
      }
      x.lineTo(1200, 800);
      x.fill();
    }
    return c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  };

  const text = async (path) => (await fetch(path)).text();
  const bytes = async (path) => (await fetch(path)).arrayBuffer();

  const image = await photo();
  const fontDir = "/node_modules/dejavu-fonts-ttf/ttf/";
  const fonts = [
    { family: "Inter", data: await bytes(`${fontDir}DejaVuSans.ttf`) },
    { family: "Lora", data: await bytes(`${fontDir}DejaVuSerif.ttf`) },
    {
      family: "Lora",
      data: await bytes(`${fontDir}DejaVuSerif-Italic.ttf`),
      descriptors: { style: "italic" },
    },
    { family: "Anton", data: await bytes(`${fontDir}DejaVuSans-Bold.ttf`) },
  ];
  const meta = {
    taken: {
      local: "2026-06-14T19:42:10",
      offset: "+02:00",
      datetime: "2026-06-14T19:42:10+02:00",
      year: 2026,
      month: 6,
      day: 14,
      hour: 19,
      minute: 42,
      second: 10,
      weekday: 0,
    },
    camera: {
      make: "Apple",
      model: "iPhone 15 Pro",
      lens: null,
      software: null,
    },
    gps: {
      lat: 50.0867611,
      lon: 14.4266667,
      altitude: 235.1,
      speedKmh: 42.5,
      direction: 271.5,
      directionRef: "true",
      timeUtc: null,
      text: "50.08676° N, 14.42667° E",
    },
    extra: { event: "Summer party" },
  };

  const IMPORT = 'import { defineShader } from "@partoska/p6a-shader/v1";';
  // A one-line shader around an edit() body (ctx is `c`).
  const S = (body) =>
    `${IMPORT}\nexport default defineShader({ edit(c) { ${body} } });`;

  const CASES = [
    { name: "lomo (canvas filter)", code: await text("/presets/lomo.ts") },
    {
      name: "lomo (filter fallback)",
      code: await text("/presets/lomo.ts"),
      forceFilterFallback: true,
    },
    {
      name: "polaroid (size(), italic Lora)",
      code: await text("/presets/polaroid.ts"),
    },
    { name: "info-strip (meta)", code: await text("/presets/info-strip.ts") },
    {
      name: "TypeScript with meta",
      code: [
        IMPORT,
        "",
        "interface Band { h: number }",
        "",
        "export default defineShader({",
        "  edit(ctx, { image, meta }): void {",
        "    const band: Band = { h: image.height * 0.12 };",
        "    ctx.drawImage(image, 0, 0);",
        "    ctx.fillStyle = 'rgba(0,0,0,0.55)';",
        "    ctx.fillRect(0, image.height - band.h, image.width, band.h);",
        "    ctx.fillStyle = '#fff';",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: script source.
        "    ctx.font = `bold ${Math.round(band.h * 0.45)}px Anton`;",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: script source.
        "    ctx.fillText(`${meta.extra.event} · ${meta.gps?.speedKmh ?? '?'} km/h`, band.h * 0.3, image.height - band.h * 0.35);",
        "  },",
        "});",
      ].join("\n"),
    },
    {
      name: "runtime error (line 5)",
      code: `${IMPORT}\ninterface A { x: number }\nexport default defineShader({\n  edit(): void {\n    (null as A | null)!.x;\n  },\n});`,
      expect: "SCRIPT_ERROR",
    },
    {
      name: "syntax error (line 3)",
      code: S("\n  let = ;\n"),
      expect: "INVALID_SCRIPT",
    },
    {
      name: "no import (line 1)",
      code: "export default defineShader({ edit() {} });",
      expect: "INVALID_SCRIPT",
    },
    {
      name: "network is gone (line 2)",
      code: S("fetch('https://example.com')"),
      expect: "SCRIPT_ERROR",
    },
    {
      name: "no importScripts / XHR / postMessage",
      code: S(
        "console.log(typeof importScripts, typeof XMLHttpRequest, typeof postMessage, typeof indexedDB); if (typeof importScripts === 'function') importScripts('https://example.com/x.js')",
      ),
      expectLog: "undefined undefined undefined undefined",
    },
    {
      name: "font not allowed",
      code: S("c.font = '20px Comic Sans MS'"),
      expect: "REJECTED",
    },
    {
      name: "infinite loop (1.5 s limit)",
      code: S("for(;;){}"),
      limits: { timeoutMs: 1500 },
      expect: "TIMEOUT",
    },
  ];

  const results = [];
  for (const c of CASES) {
    const t0 = performance.now();
    const reply = await render({
      image,
      code: c.code,
      seed: "demo",
      meta,
      fonts,
      limits: c.limits,
      forceFilterFallback: c.forceFilterFallback,
    });
    const ms = Math.round(performance.now() - t0);
    const fig = document.createElement("figure");
    const cap = document.createElement("figcaption");
    let pass;
    if (reply.ok) {
      const img = document.createElement("img");
      img.src = URL.createObjectURL(reply.result.blob);
      fig.append(img);
      const logs = reply.result.logs.map((l) => l.msg).join(" | ");
      pass =
        reply.result.api === 1 &&
        (c.expect ? false : c.expectLog ? logs === c.expectLog : true);
      cap.textContent = `${c.name}\n${reply.result.width}×${reply.result.height}, ${ms} ms${logs ? `\nlogs: ${logs}` : ""}${reply.result.warnings.length ? `\nwarnings: ${reply.result.warnings.join("; ")}` : ""}`;
      results.push({
        name: c.name,
        pass,
        ok: true,
        width: reply.result.width,
        height: reply.result.height,
        ms,
        logs,
        warnings: reply.result.warnings,
      });
    } else {
      pass =
        c.expect === reply.error.code &&
        (!c.name.includes("line ") ||
          c.name.includes(`line ${reply.error.line})`));
      cap.textContent = `${c.name}\n${reply.error.code}${reply.error.line ? ` (line ${reply.error.line})` : ""}: ${reply.error.message}\n${ms} ms`;
      results.push({
        name: c.name,
        pass,
        ok: false,
        code: reply.error.code,
        line: reply.error.line,
        message: reply.error.message,
        ms,
      });
    }
    cap.className = pass ? "ok" : "bad";
    fig.append(cap);
    grid.append(fig);
  }
  const failed = results.filter((r) => !r.pass).length;
  status.textContent = failed
    ? `${failed} of ${results.length} checks failed`
    : `All ${results.length} checks passed`;
  status.className = failed ? "bad" : "ok";
  window.__results = results;
};
