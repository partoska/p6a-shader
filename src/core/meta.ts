/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The photo metadata a script sees as `meta`. Every section but `image` and
// `extra` can be null, and so can every field inside one.

export interface MetaImage {
  originalWidth: number | null;
  originalHeight: number | null;
  megapixels: number | null;
  format: string | null;
  hasExif: boolean;
}

export interface MetaTaken {
  local: string;
  offset: string | null;
  datetime: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

export interface MetaCamera {
  make: string | null;
  model: string | null;
  lens: string | null;
  software: string | null;
}

export interface MetaExposure {
  exposureTime: number | null;
  exposureText: string | null;
  fNumber: number | null;
  iso: number | null;
  focalLength: number | null;
  focalLength35mm: number | null;
  flash: boolean | null;
}

export interface MetaGps {
  lat: number;
  lon: number;
  altitude: number | null;
  speedKmh: number | null;
  direction: number | null;
  directionRef: "true" | "magnetic" | null;
  timeUtc: string | null;
  text: string;
}

export interface MetaAuthor {
  artist: string | null;
  copyright: string | null;
  description: string | null;
}

export interface Meta {
  image: MetaImage;
  taken: MetaTaken | null;
  camera: MetaCamera | null;
  exposure: MetaExposure | null;
  gps: MetaGps | null;
  author: MetaAuthor | null;
  // What the calling application adds; {} when nothing.
  extra: Record<string, unknown>;
}

// A complete `meta` from a partial one, e.g. the hand-written metadata of a
// sample photo in the browser. JSON round trip drops anything not JSON.
export const normalizeMeta = (
  partial: Partial<Meta> | null | undefined,
  width: number,
  height: number,
): Meta => {
  const p = JSON.parse(JSON.stringify(partial ?? {})) as Partial<Meta>;
  return {
    image: p.image ?? {
      originalWidth: width,
      originalHeight: height,
      megapixels: Math.round((width * height) / 1e5) / 10,
      format: null,
      hasExif: false,
    },
    taken: p.taken ?? null,
    camera: p.camera ?? null,
    exposure: p.exposure ?? null,
    gps: p.gps ?? null,
    author: p.author ?? null,
    extra: p.extra ?? {},
  };
};
