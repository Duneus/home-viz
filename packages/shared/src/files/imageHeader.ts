export interface ImageHeader {
  width: number;
  height: number;
  /** 1..8, 1 = none */
  exifOrientation: number;
}
/** Blob.slice or fs read. */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>;

export const IMAGE_LIMITS = {
  maxBytes: 100 * 1024 ** 2,
  maxPixels: 150_000_000,
  workingMaxSide: 8000,
  lowResSide: 800,
  pdfMaxSide: 6000,
  pdfDpi: 300,
  thumbMaxSide: 400,
  /** Used by the raster worker before any WebGL context exists. */
  defaultMaxTextureSize: 4096,
} as const;

/** Refuses to walk more than this many JPEG segments (a corrupt file must not loop forever). */
const MAX_JPEG_SEGMENTS = 4096;

const u16be = (b: Uint8Array, o: number): number => ((b[o] as number) << 8) | (b[o + 1] as number);
const u32be = (b: Uint8Array, o: number): number =>
  (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0;
const u16le = (b: Uint8Array, o: number): number => (b[o] as number) | ((b[o + 1] as number) << 8);
const u24le = (b: Uint8Array, o: number): number =>
  (b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16);
const u32le = (b: Uint8Array, o: number): number =>
  ((b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16) | ((b[o + 3] as number) << 24)) >>> 0;

function ascii(b: Uint8Array, o: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(b[o + i] as number);
  return s;
}

async function readExact(read: ByteReader, size: number, offset: number, length: number): Promise<Uint8Array | null> {
  if (offset < 0 || length < 0 || offset + length > size) return null;
  const bytes = await read(offset, length);
  return bytes.length === length ? bytes : null;
}

function valid(width: number, height: number, exifOrientation = 1): ImageHeader | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return null;
  return exifOrientation >= 5 ? { width: height, height: width, exifOrientation } : { width, height, exifOrientation };
}

async function readPng(read: ByteReader, size: number): Promise<ImageHeader | null> {
  const b = await readExact(read, size, 0, 24);
  if (!b || ascii(b, 12, 4) !== 'IHDR') return null;
  return valid(u32be(b, 16), u32be(b, 20));
}

async function readWebp(read: ByteReader, size: number): Promise<ImageHeader | null> {
  const b = await readExact(read, size, 0, 30);
  if (!b || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return valid(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = u32le(b, 21);
    return valid((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8X') return valid(u24le(b, 24) + 1, u24le(b, 27) + 1);
  return null;
}

/** EXIF orientation (1..8) from an APP1 payload that starts with "Exif\0\0"; 1 when absent or malformed. */
function exifOrientationOf(app1: Uint8Array): number {
  if (app1.length < 14 || ascii(app1, 0, 4) !== 'Exif') return 1;
  const tiff = 6;
  const little = ascii(app1, tiff, 2) === 'II';
  if (!little && ascii(app1, tiff, 2) !== 'MM') return 1;
  const u16 = (o: number) => (little ? u16le(app1, o) : u16be(app1, o));
  const u32 = (o: number) => (little ? u32le(app1, o) : u32be(app1, o));
  if (u16(tiff + 2) !== 42) return 1;
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > app1.length) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > app1.length) return 1;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

async function readJpeg(read: ByteReader, size: number): Promise<ImageHeader | null> {
  const soi = await readExact(read, size, 0, 2);
  if (soi?.[0] !== 0xff || soi[1] !== 0xd8) return null;
  let offset = 2;
  let orientation = 1;
  for (let guard = 0; guard < MAX_JPEG_SEGMENTS; guard++) {
    const head = await readExact(read, size, offset, 4);
    if (head?.[0] !== 0xff) return null;
    const marker = head[1] as number;
    if (marker === 0xff) {
      offset += 1; // fill byte
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2; // standalone marker, no length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS before any frame header
    const length = u16be(head, 2);
    if (length < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const sof = await readExact(read, size, offset + 4, 5);
      if (!sof) return null;
      return valid(u16be(sof, 3), u16be(sof, 1), orientation);
    }
    if (marker === 0xe1 && length >= 8) {
      const app1 = await readExact(read, size, offset + 4, length - 2);
      if (app1) orientation = exifOrientationOf(app1);
    }
    offset += 2 + length;
  }
  return null;
}

/**
 * PNG IHDR; WebP VP8/VP8L/VP8X; JPEG: walks the marker segments by length (APPn/ICC segments of any size are
 * skipped by reading only their headers) up to SOFn, reading EXIF orientation from APP1 on the way.
 * Width/height are AFTER applying orientation 5-8 (swapped). null => corrupt.
 */
export async function readImageHeader(
  read: ByteReader,
  size: number,
  kind: 'png' | 'jpeg' | 'webp',
): Promise<ImageHeader | null> {
  if (kind === 'png') return readPng(read, size);
  if (kind === 'webp') return readWebp(read, size);
  return readJpeg(read, size);
}
