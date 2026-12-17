/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Turns the photo's EXIF into the small, clean `meta` object scripts see.
// EXIF is attacker-controlled: every string is cleaned and capped, every
// number checked. Malformed EXIF never fails the run: the affected sections
// become null.

import exifReader from "exif-reader";
import sharp, { type Metadata } from "sharp";

import type { Meta, MetaGps, MetaTaken } from "../core/meta";

export const MAX_EXIF_BYTES = 128 * 1024;

const str = (v: unknown, max = 200): string | null => {
  if (v == null) {
    return null;
  }
  const s = String(v)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: cleaning them.
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return s || null;
};
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const round = (v: number | null, d: number): number | null =>
  v == null ? null : Math.round(v * 10 ** d) / 10 ** d;
const nonEmpty = <T extends object>(o: T): T | null =>
  Object.values(o).some((v) => v != null) ? o : null;

const dms = (arr: unknown, ref: unknown, max: number): number | null => {
  if (
    !Array.isArray(arr) ||
    arr.length !== 3 ||
    !arr.every((x) => num(x) != null)
  ) {
    return null;
  }
  let v = arr[0] + arr[1] / 60 + arr[2] / 3600;
  if (ref === "S" || ref === "W") {
    v = -v;
  }
  return Math.abs(v) <= max ? round(v, 7) : null;
};

// biome-ignore lint/suspicious/noExplicitAny: exif-reader sections.
type Section = Record<string, any>;

const takenFrom = (photo: Section, image: Section): MetaTaken | null => {
  const d = [
    photo.DateTimeOriginal,
    photo.DateTimeDigitized,
    image.DateTime,
  ].find((x) => x instanceof Date && !Number.isNaN(x.getTime())) as
    | Date
    | undefined;
  if (!d) {
    return null;
  }
  // exif-reader reads the wall-clock time as if it were UTC, so the UTC
  // fields ARE what the camera clock showed.
  const local = d.toISOString().slice(0, 19);
  const offsetRaw = str(photo.OffsetTimeOriginal || photo.OffsetTime, 10);
  const offset =
    offsetRaw && /^[+-]\d{2}:\d{2}$/.test(offsetRaw) ? offsetRaw : null;
  return {
    local,
    offset,
    datetime: offset ? local + offset : local,
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  };
};

const exposureText = (t: number | null): string | null => {
  if (t == null || t <= 0) {
    return null;
  }
  return t >= 0.3 ? `${round(t, 1)}s` : `1/${Math.round(1 / t)}s`;
};

const gpsFrom = (g: Section): MetaGps | null => {
  const lat = dms(g.GPSLatitude, g.GPSLatitudeRef, 90);
  const lon = dms(g.GPSLongitude, g.GPSLongitudeRef, 180);
  if (lat == null || lon == null) {
    return null;
  }
  const alt = num(g.GPSAltitude);
  const speed = num(g.GPSSpeed);
  const speedFactor =
    ({ K: 1, M: 1.609344, N: 1.852 } as Record<string, number>)[
      g.GPSSpeedRef
    ] ?? 1;
  const dir = num(g.GPSImgDirection);
  let timeUtc: string | null = null;
  const ds = str(g.GPSDateStamp, 10);
  if (
    ds &&
    /^\d{4}:\d{2}:\d{2}$/.test(ds) &&
    Array.isArray(g.GPSTimeStamp) &&
    g.GPSTimeStamp.every((x: unknown) => num(x) != null)
  ) {
    const [h, m, s] = g.GPSTimeStamp as number[];
    const t = Date.UTC(
      +ds.slice(0, 4),
      +ds.slice(5, 7) - 1,
      +ds.slice(8, 10),
      h,
      m,
      Math.floor(s),
    );
    if (Number.isFinite(t)) {
      timeUtc = new Date(t).toISOString().replace(".000", "");
    }
  }
  return {
    lat,
    lon,
    altitude:
      alt == null ? null : round(g.GPSAltitudeRef === 1 ? -alt : alt, 1),
    speedKmh: speed == null ? null : round(speed * speedFactor, 1),
    direction: dir == null || dir < 0 || dir > 360 ? null : round(dir, 1),
    directionRef:
      g.GPSImgDirectionRef === "M"
        ? "magnetic"
        : g.GPSImgDirectionRef === "T"
          ? "true"
          : null,
    timeUtc,
    text: `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? "E" : "W"}`,
  };
};

export interface MetadataOptions {
  // Expose GPS to the script (and keep it in the copied EXIF).
  includeLocation?: boolean;
  // Trusted fields from the caller, the script's `meta.extra`. JSON only.
  extra?: Record<string, unknown> | null;
}

export interface Extracted {
  meta: Meta;
  // The raw EXIF block ("Exif\0\0" + TIFF), when small enough to use.
  exif: Buffer | null;
}

export const extractMetadata = async (
  input: Buffer,
  { includeLocation = false, extra = null }: MetadataOptions = {},
): Promise<Extracted> => {
  let m: Metadata | Record<string, never> = {};
  try {
    m = await sharp(input).metadata();
  } catch {
    // The decoder reports a bad input.
  }
  const md = m as Partial<Metadata>;

  const rotated = (md.orientation ?? 1) >= 5;
  const w = rotated ? md.height : md.width;
  const h = rotated ? md.width : md.height;
  const meta: Meta = {
    image: {
      originalWidth: num(w),
      originalHeight: num(h),
      megapixels: w && h ? round((w * h) / 1e6, 1) : null,
      format: str(md.format, 20),
      hasExif: !!md.exif,
    },
    taken: null,
    camera: null,
    exposure: null,
    gps: null,
    author: null,
    extra: extra ? JSON.parse(JSON.stringify(extra)) : {},
  };

  const exif = md.exif && md.exif.length <= MAX_EXIF_BYTES ? md.exif : null;
  if (exif) {
    let e: Section | null = null;
    try {
      e = exifReader(exif) as Section;
    } catch {
      e = null;
    }
    if (e) {
      const image: Section = e.Image || {};
      const photo: Section = e.Photo || {};
      const gps: Section = e.GPSInfo || {};
      meta.taken = takenFrom(photo, image);
      meta.camera = nonEmpty({
        make: str(image.Make, 60),
        model: str(image.Model, 80),
        lens: str(photo.LensModel, 120),
        software: str(image.Software, 80),
      });
      const t = num(photo.ExposureTime);
      const isoVal = Array.isArray(photo.ISOSpeedRatings)
        ? photo.ISOSpeedRatings[0]
        : photo.ISOSpeedRatings;
      const flash = num(photo.Flash);
      meta.exposure = nonEmpty({
        exposureTime: t,
        exposureText: exposureText(t),
        fNumber: num(photo.FNumber),
        iso: num(isoVal),
        focalLength: num(photo.FocalLength),
        focalLength35mm: num(photo.FocalLengthIn35mmFilm),
        flash: flash == null ? null : (flash & 1) === 1,
      });
      meta.author = nonEmpty({
        artist: str(image.Artist, 100),
        copyright: str(image.Copyright, 150),
        description: str(image.ImageDescription, 300),
      });
      if (includeLocation) {
        meta.gps = gpsFrom(gps);
      }
    }
  }
  return { meta, exif };
};
