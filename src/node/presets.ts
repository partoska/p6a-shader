/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The presets: the scripts in presets/, built into the CLI as text (webpack
// loads that folder as source, not as code), so `--preset` works wherever
// the CLI runs. They are ordinary scripts and run in the sandbox like any
// other; `--init` prints one to start your own from.

export interface Preset {
  name: string;
  // The first clause of the script's leading comment.
  description: string;
  code: string;
}

interface SourceContext {
  keys(): string[];
  (key: string): string;
}

// The leading // comment, up to its first colon or full stop.
const describe = (code: string): string => {
  const lines: string[] = [];
  for (const line of code.split("\n")) {
    const m = line.match(/^\/\/\s?(.*)$/);
    if (!m) {
      break;
    }
    lines.push(m[1].trim());
  }
  const text = lines.join(" ");
  return (text.match(/^(.*?)(?::\s|\.\s|\.$|$)/)?.[1] ?? text).trim();
};

const context = (
  require as unknown as {
    context(dir: string, deep: boolean, filter: RegExp): SourceContext;
  }
).context("../../presets", false, /\.ts$/);

export const PRESETS: readonly Preset[] = context
  .keys()
  .map((key) => {
    const code = context(key);
    return {
      name: key.replace(/^\.\//, "").replace(/\.ts$/, ""),
      description: describe(code),
      code,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

export const findPreset = (name: string): Preset | undefined =>
  PRESETS.find((p) => p.name === name);
