/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Only explicit calls to the legacy helpers load native code in the caller.
// For a supervised job the renderer opens the fonts and decodes the stickers.
import { resolve } from "node:path";
import type { Image } from "@napi-rs/canvas";
import { ScriptError } from "../core/errors";
import { isFontFamily, isStickerName } from "../core/limits";

export type Sticker = Image;
export interface Assets {
  /** TTF/OTF paths by family. Supply multiple paths for weights and styles. */
  fonts?: Record<string, string | readonly string[]>;
  /** Encoded sticker files by name, or images prepared with loadStickers(). */
  stickers?: Record<string, Buffer | Sticker>;
}

const registered = new Map<string, Set<string>>();
const sources = new WeakMap<Sticker, Buffer>();

const install = (family: string, path: string): void => {
  if (!isFontFamily(family)) {
    throw new Error(
      `Invalid font family "${family}": use letters, digits, spaces, - and _`,
    );
  }
  const { GlobalFonts } =
    require("@napi-rs/canvas") as typeof import("@napi-rs/canvas");
  if (!GlobalFonts.registerFromPath(path, family)) {
    throw new Error(`Could not load font ${path}`);
  }
};

export const registerFont = (family: string, path: string): void => {
  const file = resolve(path);
  install(family, file);
  const paths = registered.get(family) ?? new Set<string>();
  registered.set(family, paths.add(file));
};

export const registeredFonts = (): string[] => [...registered.keys()];

// Decoded Skia objects cannot be sent to a different process. Keep a private
// copy of the encoded source for as long as a caller holds a prepared sticker.
export const loadStickers = async (
  files: Record<string, Buffer>,
): Promise<Record<string, Sticker>> => {
  const out: Record<string, Sticker> = {};
  for (const [name, buf] of Object.entries(files)) {
    const source = Buffer.from(buf);
    out[name] = await decodeSticker(name, source);
    sources.set(out[name], source);
  }
  return out;
};

const decodeSticker = async (name: string, buf: Buffer): Promise<Sticker> => {
  if (!isStickerName(name)) {
    throw new Error(
      `Invalid sticker name "${name}": use letters, digits, - and _`,
    );
  }
  const sharp: typeof import("sharp").default = require("sharp");
  const { loadImage } =
    require("@napi-rs/canvas") as typeof import("@napi-rs/canvas");
  const png = await sharp(buf, { limitInputPixels: 16_000_000 })
    .rotate()
    .resize({
      width: 2048,
      height: 2048,
      fit: "inside",
      withoutEnlargement: true,
    })
    .png()
    .toBuffer();
  return loadImage(png);
};

export const portableAssets = ({ fonts, stickers }: Assets) => ({
  fonts:
    fonts ??
    Object.fromEntries(
      [...registered].map(([family, files]) => [family, [...files]]),
    ),
  stickers: Object.fromEntries(
    Object.entries(stickers ?? {}).map(([name, value]) => {
      const file = Buffer.isBuffer(value) ? value : sources.get(value);
      if (!file) {
        throw new ScriptError(
          "BAD_INPUT",
          `Sticker "${name}" must be a Buffer or come from loadStickers()`,
        );
      }
      return [name, file];
    }),
  ),
});

export const prepareAssets = async ({ fonts, stickers }: Assets) => {
  const decoded: Record<string, Sticker> = {};
  try {
    for (const [family, paths] of Object.entries(fonts ?? {})) {
      for (const file of typeof paths === "string" ? [paths] : paths) {
        install(family, file);
      }
    }
  } catch (e) {
    throw new ScriptError("BAD_INPUT", (e as Error).message);
  }
  try {
    for (const [name, file] of Object.entries(stickers ?? {})) {
      decoded[name] = Buffer.isBuffer(file)
        ? await decodeSticker(name, file)
        : file;
    }
  } catch (e) {
    throw new ScriptError(
      "BAD_INPUT",
      `Could not load sticker: ${(e as Error).message}`,
    );
  }
  return {
    stickers: decoded,
    families: fonts ? Object.keys(fonts) : registeredFonts(),
  };
};
