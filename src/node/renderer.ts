/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Private entry point. Read exactly one job from the supervisor and exit.
import { readFileSync, writeFileSync } from "node:fs";
import { buffer } from "node:stream/consumers";
import { deserialize } from "node:v8";
import { ScriptError } from "../core/errors";
import { prepareAssets } from "./assets";
import type { Reply, Request } from "./protocol";
import { runShaderDirect } from "./run";
import { samplePhoto } from "./sample";

const reply = (header: Reply, image?: Buffer) => {
  process.stdout.write(`${JSON.stringify(header)}\n`);
  if (image) {
    process.stdout.write(image);
  }
};

const readPhoto = (path: string) => {
  try {
    return readFileSync(path);
  } catch (e) {
    throw new ScriptError("BAD_INPUT", (e as Error).message);
  }
};

const main = async () => {
  const request: Request = deserialize(await buffer(process.stdin));
  if (request.kind === "assets") {
    await prepareAssets(request.job);
    reply({ bytes: 0 });
    return;
  }
  const input =
    request.kind === "file"
      ? readPhoto(request.input)
      : request.kind === "trial"
        ? await samplePhoto(request.sample)
        : request.job.image;
  const { image, ...result } = await runShaderDirect({
    ...request.job,
    image: input,
  });
  if (request.kind === "file") {
    writeFileSync(request.partial, image, { flag: "wx" });
  }
  const send = request.kind === "render";
  reply({ result, bytes: send ? image.length : 0 }, send ? image : undefined);
};

main().catch((e) => {
  const error =
    e instanceof ScriptError
      ? e
      : new ScriptError("ERROR", String(e?.message ?? e));
  // A thrown value can be much larger than the script itself. Keep its
  // error code and location even if the message would overflow the header.
  reply({
    error: {
      ...error.toJSON(),
      message: error.message.slice(0, 65536),
      stats: error.stats,
    },
  });
});
