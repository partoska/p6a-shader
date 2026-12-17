/*
 * p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
 * Copyright (C) 2026 Fabrika Charvat s.r.o.
 * Developed by Partoska Laboratory team, <https://lab.partoska.com>
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Copies the original photo's EXIF into the shaded JPEG. The block is rebuilt,
// not copied byte for byte:
// - Orientation becomes 1: the shaded pixels are already upright.
// - PixelXDimension and PixelYDimension become the new size.
// - The embedded thumbnail (IFD1) goes: it would show the unshaded photo.
// - MakerNote and the interoperability IFD go: they hold offsets that break
//   when moved.
// - GPS goes unless location is allowed.
// EXIF is attacker-controlled: anything malformed means no EXIF, never a
// failed run.

const TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
};

const TAG_ORIENTATION = 0x0112;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_INTEROP_IFD = 0xa005;
const TAG_MAKER_NOTE = 0x927c;
const TAG_PIXEL_X = 0xa002;
const TAG_PIXEL_Y = 0xa003;

// IFD0 tags that describe how the original stored its pixels, or point at
// the thumbnail; none of them is true for the new JPEG.
const IFD0_DROP = new Set([
  0x0100,
  0x0101,
  0x0102,
  0x0103,
  0x0106,
  0x0111,
  0x0115,
  0x0116,
  0x0117,
  0x011c,
  0x0144,
  0x0145,
  0x0201,
  0x0202,
  TAG_ORIENTATION,
  TAG_EXIF_IFD,
  TAG_GPS_IFD,
]);
const EXIF_DROP = new Set([
  TAG_MAKER_NOTE,
  TAG_INTEROP_IFD,
  TAG_PIXEL_X,
  TAG_PIXEL_Y,
]);

const MAX_ENTRIES = 512;

interface Entry {
  tag: number;
  type: number;
  count: number;
  // The value bytes, in the original byte order.
  data: Buffer;
}

class Reader {
  constructor(
    readonly buf: Buffer,
    readonly le: boolean,
  ) {}

  u16(off: number): number {
    if (off < 0 || off + 2 > this.buf.length) {
      throw new RangeError("EXIF out of bounds");
    }
    return this.le ? this.buf.readUInt16LE(off) : this.buf.readUInt16BE(off);
  }

  u32(off: number): number {
    if (off < 0 || off + 4 > this.buf.length) {
      throw new RangeError("EXIF out of bounds");
    }
    return this.le ? this.buf.readUInt32LE(off) : this.buf.readUInt32BE(off);
  }
}

const readIfd = (r: Reader, off: number): Entry[] => {
  const n = r.u16(off);
  if (n > MAX_ENTRIES) {
    throw new RangeError("EXIF IFD too large");
  }
  const entries: Entry[] = [];
  for (let i = 0; i < n; i++) {
    const e = off + 2 + i * 12;
    const tag = r.u16(e);
    const type = r.u16(e + 2);
    const count = r.u32(e + 4);
    const size = TYPE_SIZES[type];
    if (!size) {
      continue;
    }
    const total = size * count;
    if (total > r.buf.length) {
      throw new RangeError("EXIF value too large");
    }
    let data: Buffer;
    if (total <= 4) {
      data = Buffer.from(r.buf.subarray(e + 8, e + 8 + total));
    } else {
      const at = r.u32(e + 8);
      if (at + total > r.buf.length) {
        throw new RangeError("EXIF out of bounds");
      }
      data = Buffer.from(r.buf.subarray(at, at + total));
    }
    entries.push({ tag, type, count, data });
  }
  return entries;
};

const pointer = (entries: Entry[], tag: number, r: Reader): number | null => {
  const e = entries.find((x) => x.tag === tag);
  if (!e || (e.type !== 4 && e.type !== 13) || e.count !== 1) {
    return null;
  }
  const v = r.le ? e.data.readUInt32LE(0) : e.data.readUInt32BE(0);
  return v > 0 ? v : null;
};

const long = (le: boolean, tag: number, value: number): Entry => {
  const data = Buffer.alloc(4);
  if (le) {
    data.writeUInt32LE(value);
  } else {
    data.writeUInt32BE(value);
  }
  return { tag, type: 4, count: 1, data };
};

const short = (le: boolean, tag: number, value: number): Entry => {
  const data = Buffer.alloc(2);
  if (le) {
    data.writeUInt16LE(value);
  } else {
    data.writeUInt16BE(value);
  }
  return { tag, type: 3, count: 1, data };
};

const pad = (n: number): number => n + (n & 1);

// Bytes an IFD takes with its out-of-line values.
const ifdSize = (entries: Entry[]): number =>
  2 +
  entries.length * 12 +
  4 +
  entries.reduce((s, e) => s + (e.data.length > 4 ? pad(e.data.length) : 0), 0);

const writeIfd = (
  out: Buffer,
  le: boolean,
  off: number,
  entries: Entry[],
): void => {
  const w16 = (v: number, at: number) =>
    le ? out.writeUInt16LE(v, at) : out.writeUInt16BE(v, at);
  const w32 = (v: number, at: number) =>
    le ? out.writeUInt32LE(v, at) : out.writeUInt32BE(v, at);
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  w16(sorted.length, off);
  let data = off + 2 + sorted.length * 12 + 4;
  sorted.forEach((e, i) => {
    const at = off + 2 + i * 12;
    w16(e.tag, at);
    w16(e.type, at + 2);
    w32(e.count, at + 4);
    if (e.data.length <= 4) {
      e.data.copy(out, at + 8);
    } else {
      w32(data, at + 8);
      e.data.copy(out, data);
      data += pad(e.data.length);
    }
  });
  w32(0, off + 2 + sorted.length * 12);
};

export interface ExifOptions {
  width: number;
  height: number;
  gps: boolean;
}

// The rebuilt TIFF block (without the "Exif\0\0" header), or null.
export const rebuildExif = (
  exif: Buffer,
  { width, height, gps }: ExifOptions,
): Buffer | null => {
  try {
    const tiff =
      exif.subarray(0, 6).toString("binary") === "Exif\0\0"
        ? exif.subarray(6)
        : exif;
    const order = tiff.subarray(0, 2).toString("binary");
    if (order !== "II" && order !== "MM") {
      return null;
    }
    const le = order === "II";
    const r = new Reader(tiff, le);
    if (r.u16(2) !== 42) {
      return null;
    }

    const ifd0Raw = readIfd(r, r.u32(4));
    const exifOff = pointer(ifd0Raw, TAG_EXIF_IFD, r);
    const gpsOff = gps ? pointer(ifd0Raw, TAG_GPS_IFD, r) : null;
    const exifRaw = exifOff ? readIfd(r, exifOff) : [];
    const gpsRaw = gpsOff ? readIfd(r, gpsOff) : [];

    const ifd0 = ifd0Raw.filter((e) => !IFD0_DROP.has(e.tag));
    ifd0.push(short(le, TAG_ORIENTATION, 1));
    const exifIfd = exifRaw.filter((e) => !EXIF_DROP.has(e.tag));
    exifIfd.push(long(le, TAG_PIXEL_X, width), long(le, TAG_PIXEL_Y, height));

    // Pointers first, so their entries count in IFD0's size.
    ifd0.push(long(le, TAG_EXIF_IFD, 0));
    if (gpsRaw.length) {
      ifd0.push(long(le, TAG_GPS_IFD, 0));
    }
    const ifd0At = 8;
    const exifAt = ifd0At + ifdSize(ifd0);
    const gpsAt = exifAt + ifdSize(exifIfd);
    const total = gpsAt + (gpsRaw.length ? ifdSize(gpsRaw) : 0);

    const set = (tag: number, value: number) => {
      const e = ifd0.find((x) => x.tag === tag);
      if (e) {
        e.data = long(le, tag, value).data;
      }
    };
    set(TAG_EXIF_IFD, exifAt);
    set(TAG_GPS_IFD, gpsAt);

    const out = Buffer.alloc(total);
    out.write(order, 0, "binary");
    if (le) {
      out.writeUInt16LE(42, 2);
      out.writeUInt32LE(ifd0At, 4);
    } else {
      out.writeUInt16BE(42, 2);
      out.writeUInt32BE(ifd0At, 4);
    }
    writeIfd(out, le, ifd0At, ifd0);
    writeIfd(out, le, exifAt, exifIfd);
    if (gpsRaw.length) {
      writeIfd(out, le, gpsAt, gpsRaw);
    }
    return out;
  } catch {
    return null;
  }
};

// The JPEG with an APP1 Exif segment holding `tiff`, placed after the SOI and
// a JFIF APP0 if there is one. Unchanged if the block does not fit a segment.
export const insertExif = (jpeg: Buffer, tiff: Buffer): Buffer => {
  const length = 2 + 6 + tiff.length;
  if (length > 0xffff || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    return jpeg;
  }
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0 && jpeg.length > 6) {
    at = 4 + jpeg.readUInt16BE(4);
  }
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(length, 2);
  return Buffer.concat([
    jpeg.subarray(0, at),
    header,
    Buffer.from("Exif\0\0", "binary"),
    tiff,
    jpeg.subarray(at),
  ]);
};
