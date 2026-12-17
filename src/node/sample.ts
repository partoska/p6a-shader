/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The demo EXIF of the README's img/wedding.jpg.
const EXIF = {
  IFD0: { Make: "Apple", Model: "iPhone 15 Pro" },
  IFD2: {
    DateTimeOriginal: "2026:06:13 19:42:00",
    OffsetTimeOriginal: "+02:00",
    ExposureTime: "1/120",
    FNumber: "178/100",
    ISOSpeedRatings: "125",
    FocalLength: "6765/1000",
    FocalLengthIn35mmFilm: "24",
    LensModel: "iPhone 15 Pro back triple camera 6.765mm f/1.78",
  },
  IFD3: {
    GPSLatitudeRef: "N",
    GPSLatitude: "50/1 5/1 1234/100",
    GPSLongitudeRef: "E",
    GPSLongitude: "14/1 25/1 3600/100",
  },
};

export interface Sample {
  name: string;
  width: number;
  height: number;
  exif: boolean;
}

export const SAMPLES: readonly Sample[] = [
  { name: "landscape with EXIF", width: 1200, height: 800, exif: true },
  { name: "portrait without EXIF", width: 800, height: 1200, exif: false },
  { name: "small panorama without EXIF", width: 480, height: 120, exif: false },
];

// A soft gradient with some texture, so filters and pixel passes have
// something to work on.
export const samplePhoto = (s: Sample): Promise<Buffer> => {
  const sharp: typeof import("sharp").default = require("sharp");
  const data = Buffer.alloc(s.width * s.height * 3);
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const i = (y * s.width + x) * 3;
      const u = x / s.width;
      const v = y / s.height;
      data[i] = 60 + 160 * u;
      data[i + 1] = 70 + 120 * v;
      data[i + 2] = 140 + 60 * Math.sin(12 * u + 9 * v);
    }
  }
  const img = sharp(data, {
    raw: { width: s.width, height: s.height, channels: 3 },
  }).jpeg({ quality: 90 });
  return (s.exif ? img.withExif(EXIF) : img).toBuffer();
};
