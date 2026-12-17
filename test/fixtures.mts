/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Synthetic test photos and stickers, so the tests need no binary files.

import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";

const require = createRequire(import.meta.url);

// The example scripts: the presets the CLI ships, and test/scripts/ (scripts
// that need something a preset may not: a sticker, a font, fixed text).
const HERE = dirname(fileURLToPath(import.meta.url));
export const PRESETS_DIR = join(HERE, "..", "presets");
export const SCRIPTS_DIR = join(HERE, "scripts");

// Every example, as [file name, path], sorted by name.
export const allScripts = (): [string, string][] =>
  [PRESETS_DIR, SCRIPTS_DIR]
    .flatMap((d) =>
      readdirSync(d).map((f): [string, string] => [f, join(d, f)]),
    )
    .sort(([a], [b]) => a.localeCompare(b));

// The path of an example by file name, in whichever folder it is.
export const scriptPath = (file: string): string => {
  const p = [PRESETS_DIR, SCRIPTS_DIR]
    .map((d) => join(d, file))
    .find(existsSync);
  if (!p) {
    throw new Error(`no example script ${file}`);
  }
  return p;
};

export const FONT_DIR = join(
  dirname(require.resolve("dejavu-fonts-ttf/package.json")),
  "ttf",
);

// The families the example scripts use, served by DejaVu files. Lora has two
// files, to test a family registered twice.
export const FONTS: [string, string][] = [
  ["Inter", "DejaVuSans.ttf"],
  ["Anton", "DejaVuSans-Bold.ttf"],
  ["Lora", "DejaVuSerif.ttf"],
  ["Lora", "DejaVuSerif-Italic.ttf"],
  ["DejaVu Sans Mono", "DejaVuSansMono.ttf"],
  ["Noto Color Emoji", "DejaVuSans.ttf"],
].map(([family, file]) => [family, join(FONT_DIR, file)]);

export const landscape = (w = 1200, h = 800): Buffer => {
  const c = createCanvas(w, h);
  const x = c.getContext("2d");
  const sky = x.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, "#3a6ea5");
  sky.addColorStop(1, "#f4c27a");
  x.fillStyle = sky;
  x.fillRect(0, 0, w, h);
  x.fillStyle = "#fff1c1";
  x.beginPath();
  x.arc(w * 0.7, h * 0.42, h * 0.09, 0, Math.PI * 2);
  x.fill();
  const hill = (y0: number, amp: number, color: string, phase: number) => {
    x.fillStyle = color;
    x.beginPath();
    x.moveTo(0, h);
    for (let i = 0; i <= w; i += 10) {
      x.lineTo(i, y0 + Math.sin((i / w) * 6 + phase) * amp);
    }
    x.lineTo(w, h);
    x.fill();
  };
  hill(h * 0.62, h * 0.05, "#5b7d4a", 0);
  hill(h * 0.72, h * 0.04, "#3f5e35", 2);
  hill(h * 0.84, h * 0.03, "#2c4427", 4);
  x.fillStyle = "#7a4b2a";
  x.fillRect(w * 0.22, h * 0.55, w * 0.02, h * 0.2);
  x.fillStyle = "#2f6b3a";
  x.beginPath();
  x.arc(w * 0.23, h * 0.52, h * 0.08, 0, Math.PI * 2);
  x.fill();
  return c.toBuffer("image/png");
};

// 600x400 pixels stored with EXIF orientation 6, i.e. shown as 400x600.
export const rotatedJpeg = (): Promise<Buffer> =>
  sharp(landscape(600, 400)).jpeg().withMetadata({ orientation: 6 }).toBuffer();

export const star = (): Buffer => {
  const c = createCanvas(200, 200);
  const x = c.getContext("2d");
  x.fillStyle = "#ffd23f";
  x.strokeStyle = "#b8860b";
  x.lineWidth = 6;
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 40 : 95;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    x.lineTo(100 + r * Math.cos(a), 100 + r * Math.sin(a));
  }
  x.closePath();
  x.fill();
  x.stroke();
  return c.toBuffer("image/png");
};

export const heart = (): Buffer => {
  const c = createCanvas(240, 200);
  const x = c.getContext("2d");
  x.fillStyle = "#e63946";
  x.beginPath();
  x.moveTo(120, 190);
  x.bezierCurveTo(-60, 80, 40, -40, 120, 50);
  x.bezierCurveTo(200, -40, 300, 80, 120, 190);
  x.fill();
  return c.toBuffer("image/png");
};

export const EXIF = {
  IFD0: {
    Make: "Apple",
    Model: "iPhone 15 Pro",
    Software: "17.5",
    Artist: "Test Author",
    Copyright: "(c) 2026 Test",
  },
  IFD2: {
    DateTimeOriginal: "2026:06:14 19:42:10",
    OffsetTimeOriginal: "+02:00",
    ExposureTime: "1/250",
    FNumber: "178/100",
    ISOSpeedRatings: "80",
    FocalLength: "6765/1000",
    FocalLengthIn35mmFilm: "24",
    LensModel: "iPhone 15 Pro back triple camera 6.765mm f/1.78",
    Flash: "16",
  },
  IFD3: {
    GPSLatitudeRef: "N",
    GPSLatitude: "50/1 5/1 1234/100",
    GPSLongitudeRef: "E",
    GPSLongitude: "14/1 25/1 3600/100",
    GPSAltitudeRef: "0",
    GPSAltitude: "23512/100",
    GPSSpeedRef: "K",
    GPSSpeed: "4250/100",
    GPSImgDirectionRef: "T",
    GPSImgDirection: "27150/100",
    GPSDateStamp: "2026:06:14",
    GPSTimeStamp: "17/1 42/1 10/1",
  },
};

// A landscape JPEG with realistic phone EXIF: date and offset, camera, lens,
// exposure, GPS with speed, altitude and direction.
export const exifJpeg = (): Promise<Buffer> =>
  sharp(landscape()).jpeg({ quality: 90 }).withExif(EXIF).toBuffer();

// The same, stored sideways (orientation 6) with an embedded thumbnail.
export const exifRotatedJpeg = (): Promise<Buffer> =>
  sharp(landscape(600, 400))
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExif(EXIF)
    .toBuffer();

// EXIF with hostile strings: control characters and a 5,000-char Artist.
export const hostileExifJpeg = (): Promise<Buffer> =>
  sharp(landscape(300, 200))
    .jpeg()
    .withExif({
      IFD0: { Make: "Evil\u0007\u001b[31mCorp", Artist: "A".repeat(5000) },
      IFD2: { DateTimeOriginal: "not a date" },
    })
    .toBuffer();

// ---- Time limits

// How far past its time limit a hostile run may end in the tests. The limit
// is soft (checked between drawing calls; one call takes up to ~3.5 s on
// 64 MP), and CI machines are slower than a laptop. Before the fix these
// runs took 40 s or more, so this margin still tells the two apart.
export const OVERRUN_MS = 6000;

// ---- Scripts

export const IMPORT = 'import { defineShader } from "@partoska/p6a-shader/v1";';

// A one-line test shader around an edit() body: ctx is `c`, the photo `i`,
// and meta, sticker, stickerNames and fontNames are in scope. `top` goes between the
// import and the export. The body is on line 2 when `top` is empty.
export const S = (body: string, top = "") =>
  `${IMPORT}\n${top}export default defineShader({ edit(c, { image: i, meta, sticker, stickerNames, fontNames }) { ${body} } });`;
