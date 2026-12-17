/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A script is a module with one shape:
//
//   import { defineShader } from "@partoska/p6a-shader/v1";
//
//   export default defineShader({
//     size(input) { ... },        // optional
//     edit(ctx, input) { ... },
//   });
//
// The import names the script API version. compile() reads it without
// running anything, checks the shape, and turns the module into a plain
// script for the sandbox: the import becomes "use strict" (modules are
// strict) and `export default` an assignment to __p6a_shader, which the
// prelude declares. Every line and, where it fits, every column stays where
// it was, so errors point at the user's code.

import { parse } from "acorn";

import { getApi } from "../api";
import { ScriptError } from "./errors";
import { stripTypes } from "./strip";

export const MODULE = "@partoska/p6a-shader";
const MODULE_RE = /^@partoska\/p6a-shader\/v(\d+)$/;
const IMPORT_LINE = `import { defineShader } from "${MODULE}/v1";`;
const KEYS = ["edit", "size"];
const EXPORT_TARGET = "__p6a_shader=";

export interface Compiled {
  // The script API version the script imports.
  api: number;
  // Plain JavaScript to run as a script.
  js: string;
}

// biome-ignore lint/suspicious/noExplicitAny: acorn's ESTree nodes.
type Node = any;

const fail = (message: string, node?: Node): never => {
  throw new ScriptError(
    "INVALID_SCRIPT",
    message,
    node?.loc
      ? { line: node.loc.start.line, column: node.loc.start.column + 1 }
      : {},
  );
};

// Spaces in place of text, keeping its line breaks.
const blank = (text: string) => text.replace(/[^\n]/g, " ");

const isFunction = (node: Node) =>
  node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression";

// The function a name refers to at the script's top level: a function
// declaration, or a const/let/var given a function (`const draw = ...`).
const topLevelFunction = (body: Node[], name: string): Node => {
  for (const node of body) {
    if (node.type === "FunctionDeclaration" && node.id?.name === name) {
      return node;
    }
    if (node.type === "VariableDeclaration") {
      for (const d of node.declarations as Node[]) {
        if (
          d.id.type === "Identifier" &&
          d.id.name === name &&
          d.init &&
          isFunction(d.init)
        ) {
          return d.init;
        }
      }
    }
  }
  return null;
};

const checkDefinition = (call: Node, body: Node[]) => {
  const how = "export default defineShader({ edit(ctx, input) { ... } })";
  if (
    call.type !== "CallExpression" ||
    call.callee.type !== "Identifier" ||
    call.callee.name !== "defineShader"
  ) {
    fail(`The script must export its shader as ${how}`, call);
  }
  const [def, ...rest] = call.arguments as Node[];
  if (!def || rest.length || def.type !== "ObjectExpression") {
    fail(`defineShader() takes one object: ${how}`, call);
  }
  let hasEdit = false;
  for (const p of def.properties as Node[]) {
    if (p.type !== "Property" || p.computed) {
      fail(`defineShader() takes only edit and size, written out: ${how}`, p);
    }
    const key = p.key.type === "Identifier" ? p.key.name : String(p.key.value);
    if (!KEYS.includes(key)) {
      fail(`Unknown key "${key}" in defineShader(); expected edit and size`, p);
    }
    if (!isFunction(p.value) && p.value.type !== "Identifier") {
      fail(`${key} must be a function`, p.value);
    }
    // It runs synchronously: an async edit() would return at its first
    // await and draw nothing after it, a generator would not run at all.
    // Refuse both here, with their line, also when named (edit: draw); the
    // prelude refuses what this cannot see.
    const fn = isFunction(p.value)
      ? p.value
      : topLevelFunction(body, p.value.name);
    if (fn?.async || fn?.generator) {
      fail(
        fn.generator
          ? `${key} must not be a generator: it would return without running its body`
          : `${key} must not be async: it runs synchronously, and nothing after an await would reach the photo`,
        fn,
      );
    }
    if (key === "edit") {
      hasEdit = true;
    }
  }
  if (!hasEdit) {
    fail(`defineShader() needs edit: ${how}`, def);
  }
};

export const compile = (code: unknown, maxCodeBytes: number): Compiled => {
  if (typeof code !== "string") {
    return fail("The script must be text");
  }
  if (new TextEncoder().encode(code).length > maxCodeBytes) {
    return fail(`The script must be at most ${maxCodeBytes} bytes`);
  }

  const js = stripTypes(code);
  let program: Node;
  try {
    program = parse(js, {
      ecmaVersion: "latest",
      sourceType: "module",
      locations: true,
    });
  } catch (e) {
    const err = e as Error & { loc?: { line: number; column: number } };
    throw new ScriptError(
      "INVALID_SCRIPT",
      err.message.replace(/\s*\(\d+:\d+\)\s*$/, ""),
      err.loc ? { line: err.loc.line, column: err.loc.column + 1 } : {},
    );
  }

  // The export first: when it is not defineShader(...), the import is
  // unused, and stripping the types has already removed it.
  const body = program.body as Node[];
  let exported: Node = null;
  for (const node of body) {
    if (node.type === "ExportDefaultDeclaration" && !exported) {
      exported = node;
    } else if (node.type.startsWith("Export")) {
      fail(
        "A script exports one thing: export default defineShader({ ... })",
        node,
      );
    }
  }
  if (!exported) {
    fail(
      "The script must export its shader: export default defineShader({ edit(ctx, input) { ... } })",
    );
  }
  checkDefinition(exported.declaration, body);

  const first = body[0];
  if (first?.type !== "ImportDeclaration") {
    fail(`The script must start with ${IMPORT_LINE}`, first);
  }
  const match = MODULE_RE.exec(String(first.source.value));
  if (!match) {
    fail(
      `Scripts can import only defineShader, from "${MODULE}/v1": ${IMPORT_LINE}`,
      first,
    );
  }
  const [spec, ...more] = first.specifiers as Node[];
  if (
    more.length ||
    spec?.type !== "ImportSpecifier" ||
    spec.imported.name !== "defineShader" ||
    spec.local.name !== "defineShader"
  ) {
    fail(`Import defineShader by its name: ${IMPORT_LINE}`, first);
  }
  const api = Number(match?.[1]);
  try {
    getApi(api);
  } catch (e) {
    fail((e as Error).message, first.source);
  }
  for (const node of body.slice(1)) {
    if (node.type === "ImportDeclaration") {
      fail(`Scripts can import only defineShader, once: ${IMPORT_LINE}`, node);
    }
  }

  // The rewrite: same length where possible, never a line more or less.
  const head = js.slice(exported.start, exported.declaration.start);
  const target =
    !head.includes("\n") && head.length >= EXPORT_TARGET.length
      ? EXPORT_TARGET.padEnd(head.length)
      : EXPORT_TARGET + head.replace(/[^\n]/g, "");
  const imp = js.slice(first.start, first.end);
  const strict = '"use strict";';
  const out =
    js.slice(0, first.start) +
    (imp.length >= strict.length && !imp.slice(0, strict.length).includes("\n")
      ? strict + blank(imp.slice(strict.length))
      : `${strict}${imp.replace(/[^\n]/g, "")}`) +
    js.slice(first.end, exported.start) +
    target +
    js.slice(exported.declaration.start);
  return { api, js: out };
};
