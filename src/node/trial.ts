/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// `p6a-shader --check`: the script's shape (check()), then trial renders on
// three generated photos chosen to break what scripts most often get wrong:
// a landscape with full EXIF, a portrait with none (every meta field
// missing, as for a screenshot) and a small panorama (extreme proportions,
// sizes that round to nothing). Nothing is written.

import { check } from "../core/check";
import { type LogLine, SCRIPT_FAULTS, ScriptError } from "../core/errors";
import type { ShaderJob } from "./run";
import { SAMPLES, samplePhoto } from "./sample";
import { runShaderDirect, supervise } from "./supervisor";

export interface TrialResult {
  photo: string;
  input: { width: number; height: number };
  ok: boolean;
  ms: number;
  output?: { width: number; height: number };
  code?: string;
  message?: string;
  line?: number | null;
  column?: number | null;
  logs: LogLine[];
}

export interface CheckReport {
  ok: boolean;
  api: number | null;
  code: string | null;
  message: string | null;
  line: number | null;
  column: number | null;
  trials: TrialResult[];
}

export const runCheck = async (
  job: Omit<ShaderJob, "image">,
  direct: boolean,
): Promise<CheckReport> => {
  const shape = check(job.code);
  if (!shape.ok) {
    return { ...shape, trials: [] };
  }
  const trials: TrialResult[] = [];
  for (const s of SAMPLES) {
    const base = {
      photo: s.name,
      input: { width: s.width, height: s.height },
    };
    const t0 = performance.now();
    try {
      const r = direct
        ? await runShaderDirect({ ...job, image: await samplePhoto(s) })
        : await supervise({ kind: "trial", job, sample: s });
      trials.push({
        ...base,
        ok: true,
        ms: Math.round(performance.now() - t0),
        output: { width: r.width, height: r.height },
        logs: r.logs,
      });
    } catch (e) {
      if (!(e instanceof ScriptError) || !SCRIPT_FAULTS.includes(e.code)) {
        throw e;
      }
      trials.push({
        ...base,
        ok: false,
        ms: Math.round(performance.now() - t0),
        code: e.code,
        message: e.message,
        line: e.line,
        column: e.column,
        logs: e.logs,
      });
    }
  }
  const failed = trials.find((t) => !t.ok);
  return {
    ok: !failed,
    api: shape.api,
    code: failed?.code ?? null,
    message: failed ? `${failed.photo}: ${failed.message}` : null,
    line: failed?.line ?? null,
    column: failed?.column ?? null,
    trials,
  };
};

const at = (line?: number | null, column?: number | null) =>
  line ? ` (line ${line}${column ? `:${column}` : ""})` : "";

// The report as text, for people.
export const formatReport = (name: string, r: CheckReport): string => {
  if (r.api === null) {
    return `${name}: ${r.code}  ${r.message}${at(r.line, r.column)}\n`;
  }
  const width = Math.max(...SAMPLES.map((s) => s.name.length));
  const lines = [`${name}: structure ok, API v${r.api}`];
  for (const t of r.trials) {
    const head = `  ${t.photo.padEnd(width)}  ${t.input.width}x${t.input.height}`;
    lines.push(
      t.ok
        ? `${head}  ok  -> ${t.output?.width}x${t.output?.height}  ${t.ms} ms`
        : `${head}  ${t.code}  ${t.message}${at(t.line, t.column)}`,
    );
    for (const log of t.logs) {
      lines.push(`    ${log.level}: ${log.msg}`);
    }
  }
  lines.push(
    r.ok
      ? "All trial renders passed. Next: render a real photo and look at it."
      : "Fix the script and run --check again.",
  );
  return `${lines.join("\n")}\n`;
};
