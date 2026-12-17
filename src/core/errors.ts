/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// SCRIPT_FAULTS excludes bad inputs and renderer failures.
export type ErrorCode =
  | "INVALID_SCRIPT" // Syntax error, no edit(), unsupported API version.
  | "SCRIPT_ERROR" // The script threw.
  | "TIMEOUT" // The script ran past the time limit.
  | "MEMORY" // The script went over the memory limit.
  | "REJECTED" // The script used something outside the allowlists.
  | "ERROR" // The renderer failed, e.g. a native crash.
  | "BAD_INPUT"; // The photo (or another input) could not be used.

export const SCRIPT_FAULTS: readonly ErrorCode[] = [
  "INVALID_SCRIPT",
  "SCRIPT_ERROR",
  "TIMEOUT",
  "MEMORY",
  "REJECTED",
];

export interface LogLine {
  level: string;
  msg: string;
}

export interface Stats {
  totalMs: number;
  cpuMs: number | null;
  ops: number;
  hostDrawMs: number;
  pixelCalls: number;
}

export interface ScriptErrorExtra {
  line?: number;
  column?: number;
  logs?: LogLine[];
  stats?: Stats;
}

export class ScriptError extends Error {
  code: ErrorCode;
  line?: number;
  column?: number;
  logs: LogLine[];
  stats?: Stats;

  constructor(code: ErrorCode, message: string, extra: ScriptErrorExtra = {}) {
    super(message);
    this.name = "ScriptError";
    this.code = code;
    this.line = extra.line;
    this.column = extra.column;
    this.logs = extra.logs ?? [];
    this.stats = extra.stats;
  }

  // What the CLI prints and the browser worker posts back.
  toJSON() {
    return {
      code: this.code,
      message: this.message,
      line: this.line ?? null,
      column: this.column ?? null,
      logs: this.logs,
    };
  }
}

// A drawing operation outside the allowlists (REJECTED), or drawing that ran
// past the time limit (TIMEOUT). It is sticky: a script that catches it still
// fails.
export class Violation extends Error {
  readonly code: "REJECTED" | "TIMEOUT";

  constructor(message: string, code: "REJECTED" | "TIMEOUT" = "REJECTED") {
    super(code === "REJECTED" ? `Rejected: ${message}` : message);
    this.name = "Violation";
    this.code = code;
  }
}

// The line and column of an error in the script named `file` (user.js
// unless the runner loaded it from elsewhere), from the error's stack. V8
// writes "(file:L:C)", JavaScriptCore "fn@file:L:C".
export const locate = (
  err: unknown,
  file = "user.js",
): { line?: number; column?: number } => {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String((err as Error | undefined)?.stack ?? "").match(
    new RegExp(`${escaped}:(\\d+):(\\d+)`),
  );
  return match ? { line: Number(match[1]), column: Number(match[2]) } : {};
};
