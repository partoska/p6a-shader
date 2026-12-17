/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { SCRIPT_FAULTS, ScriptError } from "../core/errors";
import type { ShaderJob, ShaderResult } from "./run";
import type { Sample } from "./sample";

type Options = Omit<ShaderJob, "image">;
export type Render =
  | { kind: "render"; job: ShaderJob }
  | { kind: "trial"; job: Options; sample: Sample }
  | { kind: "file"; job: Options; input: string; partial: string };
export type Preflight = { kind: "assets"; job: Options };
export type Request = Render | Preflight;

// Only the trusted parent serializes V8 objects. The reply is one bounded
// line of JSON followed by exactly the advertised number of image bytes.
export type Reply =
  | {
      error: ReturnType<ScriptError["toJSON"]> & {
        stats?: ScriptError["stats"];
      };
    }
  | { result?: Omit<ShaderResult, "image">; bytes: number };

const MAX_HEADER = 1024 ** 2;
const MAX_IMAGE = 320 * 1024 ** 2; // Room for a 64 MP RGBA PNG and overhead.
const invalid = () =>
  new ScriptError("ERROR", "Invalid response from the renderer");

// Chunks can split anywhere, including in the middle of a UTF-8 character.
// Bound the header before parsing it and copy pixels straight into the
// caller's Buffer. Its backing store must never include logs or metadata.
export class Receiver {
  private header: Buffer[] = [];
  private size = 0;
  private reply?: Reply;
  private image = Buffer.alloc(0);
  private offset = 0;

  constructor(private kind: Request["kind"]) {}

  push(chunk: Buffer) {
    if (!this.reply) {
      const end = chunk.indexOf(10);
      const part = end < 0 ? chunk : chunk.subarray(0, end);
      this.size += part.length;
      if (this.size > MAX_HEADER) {
        throw invalid();
      }
      this.header.push(part);
      if (end < 0) {
        return;
      }
      const reply: Reply = JSON.parse(
        Buffer.concat(this.header).toString("utf8"),
      );
      this.header = [];
      if ("error" in reply) {
        const { code, message, logs } = reply.error;
        if (
          (!SCRIPT_FAULTS.includes(code) &&
            code !== "BAD_INPUT" &&
            code !== "ERROR") ||
          typeof message !== "string" ||
          !Array.isArray(logs)
        ) {
          throw invalid();
        }
      } else if (this.kind === "assets") {
        if (reply.result || reply.bytes !== 0) {
          throw invalid();
        }
      } else {
        const { result, bytes } = reply;
        if (
          !result ||
          !Number.isInteger(result.width) ||
          !Number.isInteger(result.height) ||
          !Array.isArray(result.logs) ||
          !Number.isSafeInteger(bytes) ||
          (this.kind === "render"
            ? bytes <= 0 || bytes > MAX_IMAGE
            : bytes !== 0)
        ) {
          throw invalid();
        }
        this.image = Buffer.alloc(bytes);
      }
      this.reply = reply;
      chunk = chunk.subarray(end + 1);
    }
    if (chunk.length > this.image.length - this.offset) {
      throw invalid();
    }
    this.offset += chunk.copy(this.image, this.offset);
  }

  // Whether a whole error reply arrived. The only reply that stands when
  // the renderer then fails to exit cleanly.
  get failed(): boolean {
    return (
      this.reply !== undefined &&
      "error" in this.reply &&
      this.offset === this.image.length
    );
  }

  finish(): ShaderResult | undefined {
    if (!this.reply || this.offset !== this.image.length) {
      throw invalid();
    }
    if ("error" in this.reply) {
      const { code, message, logs, stats, line, column } = this.reply.error;
      throw new ScriptError(code, message, {
        logs,
        stats,
        line: line ?? undefined,
        column: column ?? undefined,
      });
    }
    if (this.reply.result) {
      return { ...this.reply.result, image: this.image };
    }
  }
}
