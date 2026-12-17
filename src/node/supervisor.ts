/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { availableParallelism, totalmem } from "node:os";
import { join } from "node:path";
import { serialize } from "node:v8";
import { ScriptError } from "../core/errors";
import { DEFAULT_LIMITS } from "../core/limits";
import { portableAssets } from "./assets";
import {
  type Preflight,
  Receiver,
  type Render,
  type Request,
} from "./protocol";
import type { ShaderJob, ShaderResult } from "./run";

// A 48 MP render peaks at about 2.3 GB. Respect container limits too.
export const defaultJobs = (): number => {
  const memory = Math.min(totalmem(), process.constrainedMemory() || Infinity);
  return Math.max(
    1,
    Math.min(availableParallelism(), Math.floor(memory / (2.5 * 1024 ** 3))),
  );
};

const failure = (message: string) => new ScriptError("ERROR", message);

// The end of the renderer's stderr, kept for the message when it crashes:
// a native crash says why only there.
const STDERR_TAIL = 4096;

// Whether this process runs with --no-node-snapshot, which isolated-vm needs.
export const hasNoSnapshot = (): boolean =>
  process.execArgv.some((flag) => /^--no[-_]node[-_]snapshot$/.test(flag)) ||
  /(?:^|\s)--no[-_]node[-_]snapshot(?:\s|$)/.test(
    process.env.NODE_OPTIONS ?? "",
  );

// Don't inherit application secrets, NODE_OPTIONS, loaders or debug flags.
const environment = () => {
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "SystemRoot",
    "WINDIR",
    "TMPDIR",
    "TEMP",
    "TMP",
    "LANG",
    "LC_ALL",
    "TZ",
  ]) {
    env[key] = process.env[key];
  }
  return env;
};

const startRenderer = () => {
  try {
    return spawn(
      process.execPath,
      ["--no-node-snapshot", join(__dirname, "renderer.js")],
      {
        env: environment(),
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
  } catch (e) {
    throw failure(`Could not start the renderer: ${(e as Error).message}`);
  }
};

const active = new Set<ChildProcess>();
export const stopRenderers = () => {
  for (const child of active) {
    child.kill("SIGKILL");
  }
};

export function supervise(request: Preflight): Promise<undefined>;
export function supervise(request: Render): Promise<ShaderResult>;
export async function supervise(
  request: Request,
): Promise<ShaderResult | undefined> {
  const timeout = request.job.limits?.timeoutMs ?? DEFAULT_LIMITS.timeoutMs;
  // Also cover startup, asset preparation, the drawing overrun and encoding.
  // Tests can shorten the grace period to exercise a genuinely stuck child.
  const grace = Number(process.env.P6A_SHADER_KILL_GRACE_MS ?? 15_000);
  const deadline = Math.min(
    2_147_483_647,
    timeout + (Number.isFinite(grace) ? grace : 15_000),
  );
  let input: Buffer;
  try {
    input = serialize(request);
  } catch (e) {
    throw new ScriptError(
      "BAD_INPUT",
      `Cannot send job to renderer: ${(e as Error).message}`,
    );
  }
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const child = startRenderer();
    if (!active.size) {
      process.once("exit", stopRenderers);
    }
    active.add(child);
    let error: ScriptError | undefined;
    const stop = (why: ScriptError) => {
      error ??= why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(
      () => {
        const ms = Math.round(performance.now() - start);
        stop(
          new ScriptError(
            "TIMEOUT",
            `killed after ${ms} ms (time limit ${timeout} ms)`,
          ),
        );
      },
      Math.max(1, deadline),
    );
    const receiver = new Receiver(request.kind);
    let stderr = Buffer.alloc(0);
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = Buffer.concat([stderr, chunk]);
      if (stderr.length > STDERR_TAIL) {
        stderr = stderr.subarray(stderr.length - STDERR_TAIL);
      }
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (error) {
        return;
      }
      try {
        receiver.push(chunk);
      } catch {
        stop(failure("Invalid response from the renderer"));
      }
    });
    child.on("error", (e) => {
      error ??= failure(e.message);
    });
    child.stdout.on("error", (e) => stop(failure(e.message)));
    child.stdin.on("error", () => {
      // A child can exit before reading the job. Report its exit below.
    });
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      active.delete(child);
      if (!active.size) {
        process.off("exit", stopRenderers);
      }
      if (error) {
        reject(error);
        return;
      }
      // Success needs a whole reply and a clean exit. A renderer that dies
      // after a successful reply may have died before finishing its work
      // (writing the file), so that is an ERROR. A whole error reply stands
      // though: isolated-vm can crash tearing down an isolate that hit its
      // memory limit, and MEMORY is the real outcome then.
      if (status !== 0 && !receiver.failed) {
        const tail = stderr.toString("utf8").trim();
        reject(
          failure(
            (signal
              ? `The renderer crashed (${signal})`
              : `The renderer exited with ${status}`) +
              (tail ? `: ${tail}` : ""),
          ),
        );
        return;
      }
      try {
        resolve(receiver.finish());
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(input);
  });
}

// Queue before copying any photos. The CLI batch scheduler instead applies
// its own --jobs limit and calls supervise() once per file.
const pending: (() => void)[] = [];
let running = 0;

/** Run one shader in a fresh, supervised renderer process. */
export const runShader = async (job: ShaderJob): Promise<ShaderResult> => {
  const { image, code, seed, metadata, output, limits } = job;
  const assets = portableAssets(job);
  if (running >= defaultJobs()) {
    await new Promise<void>((ready) => pending.push(ready));
  } else {
    running++;
  }
  try {
    return await supervise({
      kind: "render",
      job: { image, code, seed, metadata, output, limits, ...assets },
    });
  } finally {
    const next = pending.shift();
    if (next) {
      next();
    } else {
      running--;
    }
  }
};

/** Run the same sandbox in this process. Start Node with --no-node-snapshot. */
export const runShaderDirect = async (
  job: ShaderJob,
): Promise<ShaderResult> => {
  if (!hasNoSnapshot()) {
    throw new ScriptError(
      "ERROR",
      "runShaderDirect() requires node --no-node-snapshot. Use runShader() for automatic setup.",
    );
  }
  // Loading isolated-vm in a normal Node host can itself be fatal.
  const engine = require("./run") as typeof import("./run");
  return engine.runShaderDirect(job);
};
