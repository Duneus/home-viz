import { describe, expect, it } from 'vitest';
import { type ByteReader, checkGltfJson, readGlbJson, readImageHeader, sniff } from '../src';

const reader =
  (bytes: Uint8Array): ByteReader =>
  async (offset, length) =>
    bytes.subarray(offset, offset + length);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
const be16 = (n: number) => Uint8Array.of(n >> 8, n & 0xff);
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff);

function png(width: number, height: number): Uint8Array {
  return concat(
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    be32(13),
    ascii('IHDR'),
    be32(width),
    be32(height),
    Uint8Array.of(8, 6, 0, 0, 0),
    be32(0),
  );
}

function segment(marker: number, payload: Uint8Array): Uint8Array {
  return concat(Uint8Array.of(0xff, marker), be16(payload.length + 2), payload);
}
function exifApp1(orientation: number, littleEndian = true): Uint8Array {
  const u16 = (n: number) => (littleEndian ? Uint8Array.of(n & 0xff, n >> 8) : be16(n));
  const u32 = (n: number) => (littleEndian ? le32(n) : be32(n));
  const tiff = concat(
    ascii(littleEndian ? 'II' : 'MM'),
    u16(42),
    u32(8),
    u16(1),
    u16(0x0112),
    u16(3),
    u32(1),
    u16(orientation),
    u16(0),
    u32(0),
  );
  return segment(0xe1, concat(ascii('Exif\0\0'), tiff));
}
function sof0(width: number, height: number): Uint8Array {
  const components = Uint8Array.of(3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  return segment(0xc0, concat(Uint8Array.of(8), be16(height), be16(width), components));
}
const SOI = Uint8Array.of(0xff, 0xd8);

function riffWebp(chunk: string, data: Uint8Array): Uint8Array {
  return concat(ascii('RIFF'), le32(4 + 8 + data.length), ascii('WEBP'), ascii(chunk), le32(data.length), data);
}
function webpVp8x(width: number, height: number): Uint8Array {
  const le24 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff);
  return riffWebp('VP8X', concat(Uint8Array.of(0, 0, 0, 0), le24(width - 1), le24(height - 1)));
}

describe('sniff', () => {
  it('recognises each kind by magic bytes', () => {
    expect(sniff(png(1, 1).subarray(0, 16))).toBe('png');
    expect(sniff(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(sniff(webpVp8x(3, 3).subarray(0, 16))).toBe('webp');
    expect(sniff(ascii('%PDF-1.7\n'))).toBe('pdf');
    expect(sniff(ascii('glTF\x02\0\0\0'))).toBe('glb');
    expect(sniff(ascii('  \n{"asset"'))).toBe('gltf-json');
    expect(sniff(concat(Uint8Array.of(0xef, 0xbb, 0xbf), ascii('{}')))).toBe('gltf-json');
  });

  it('answers unknown for anything else, including short and empty input', () => {
    expect(sniff(new Uint8Array(0))).toBe('unknown');
    expect(sniff(ascii('GIF89a'))).toBe('unknown');
    expect(sniff(ascii('RIFF....WAVE'))).toBe('unknown');
    expect(sniff(Uint8Array.of(0x89, 0x50))).toBe('unknown');
    expect(sniff(ascii('   '))).toBe('unknown');
  });
});

describe('readImageHeader: PNG', () => {
  it('reads IHDR, including a 20000 x 20000 header-only file', async () => {
    const bytes = png(20000, 20000);
    expect(await readImageHeader(reader(bytes), bytes.length, 'png')).toEqual({
      width: 20000,
      height: 20000,
      exifOrientation: 1,
    });
  });

  it('rejects truncated, zero-sized and non-IHDR files', async () => {
    const bytes = png(10, 10);
    expect(await readImageHeader(reader(bytes), 20, 'png')).toBeNull();
    expect(await readImageHeader(reader(png(0, 10)), 33, 'png')).toBeNull();
    const notIhdr = Uint8Array.from(bytes);
    notIhdr.set(ascii('IDAT'), 12);
    expect(await readImageHeader(reader(notIhdr), notIhdr.length, 'png')).toBeNull();
  });
});

describe('readImageHeader: JPEG', () => {
  it('reads SOF dimensions', async () => {
    const bytes = concat(SOI, sof0(640, 480));
    expect(await readImageHeader(reader(bytes), bytes.length, 'jpeg')).toEqual({
      width: 640,
      height: 480,
      exifOrientation: 1,
    });
  });

  it('swaps width and height for EXIF orientation 5-8 but not for 1-4', async () => {
    for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const bytes = concat(SOI, exifApp1(orientation, false), sof0(100, 50));
      const h = await readImageHeader(reader(bytes), bytes.length, 'jpeg');
      expect(h).toEqual(
        orientation >= 5
          ? { width: 50, height: 100, exifOrientation: orientation }
          : { width: 100, height: 50, exifOrientation: orientation },
      );
    }
  });

  it('reads little-endian EXIF too', async () => {
    const bytes = concat(SOI, exifApp1(6, true), sof0(100, 50));
    expect(await readImageHeader(reader(bytes), bytes.length, 'jpeg')).toEqual({
      width: 50,
      height: 100,
      exifOrientation: 6,
    });
  });

  it('skips a 2 MiB ICC profile (many APP2 segments) by reading only segment headers', async () => {
    const icc = segment(0xe2, new Uint8Array(65533));
    const segments = Array.from({ length: 33 }, () => icc); // 33 x 64 KiB > 2 MiB
    const bytes = concat(SOI, exifApp1(6), ...segments, sof0(4000, 3000));
    expect(bytes.length).toBeGreaterThan(2 * 1024 * 1024);
    let bytesRead = 0;
    const counting: ByteReader = async (offset, length) => {
      bytesRead += length;
      return bytes.subarray(offset, offset + length);
    };
    expect(await readImageHeader(counting, bytes.length, 'jpeg')).toEqual({
      width: 3000,
      height: 4000,
      exifOrientation: 6,
    });
    expect(bytesRead).toBeLessThan(1024);
  });

  it('skips fill bytes and standalone markers', async () => {
    const bytes = concat(SOI, Uint8Array.of(0xff, 0xff, 0xff, 0x01), sof0(7, 9));
    expect(await readImageHeader(reader(bytes), bytes.length, 'jpeg')).toEqual({
      width: 7,
      height: 9,
      exifOrientation: 1,
    });
  });

  it('returns null for a missing SOF, a truncated file, a bad SOI or zero dimensions', async () => {
    const sos = concat(SOI, segment(0xdb, new Uint8Array(10)), Uint8Array.of(0xff, 0xda, 0, 2));
    expect(await readImageHeader(reader(sos), sos.length, 'jpeg')).toBeNull();
    const truncated = concat(SOI, sof0(10, 10)).subarray(0, 8);
    expect(await readImageHeader(reader(truncated), truncated.length, 'jpeg')).toBeNull();
    expect(await readImageHeader(reader(ascii('hello world')), 11, 'jpeg')).toBeNull();
    const zero = concat(SOI, sof0(0, 10));
    expect(await readImageHeader(reader(zero), zero.length, 'jpeg')).toBeNull();
  });

  it('ignores a malformed EXIF block', async () => {
    const bytes = concat(SOI, segment(0xe1, ascii('Exif\0\0garbage-garbage')), sof0(20, 10));
    expect(await readImageHeader(reader(bytes), bytes.length, 'jpeg')).toEqual({
      width: 20,
      height: 10,
      exifOrientation: 1,
    });
  });
});

describe('readImageHeader: WebP', () => {
  it('reads VP8X', async () => {
    const bytes = webpVp8x(1234, 567);
    expect(await readImageHeader(reader(bytes), bytes.length, 'webp')).toEqual({
      width: 1234,
      height: 567,
      exifOrientation: 1,
    });
  });

  it('reads VP8L', async () => {
    const bits = le32(300 - 1 + ((200 - 1) << 14));
    const bytes = riffWebp('VP8L', concat(Uint8Array.of(0x2f), bits, new Uint8Array(5)));
    expect(await readImageHeader(reader(bytes), bytes.length, 'webp')).toEqual({
      width: 300,
      height: 200,
      exifOrientation: 1,
    });
  });

  it('reads lossy VP8', async () => {
    const data = concat(Uint8Array.of(0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x01, 0xf0, 0x00), new Uint8Array(4));
    const bytes = riffWebp('VP8 ', data);
    expect(await readImageHeader(reader(bytes), bytes.length, 'webp')).toEqual({
      width: 320,
      height: 240,
      exifOrientation: 1,
    });
  });

  it('rejects unknown chunks and short files', async () => {
    const bytes = Uint8Array.from(webpVp8x(5, 5));
    bytes.set(ascii('JUNK'), 12);
    expect(await readImageHeader(reader(bytes), bytes.length, 'webp')).toBeNull();
    expect(await readImageHeader(reader(bytes), 10, 'webp')).toBeNull();
  });
});

function glb(json: unknown, binLength = 0): Uint8Array {
  const text = ascii(JSON.stringify(json));
  const padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(0x20);
  padded.set(text);
  const bin = concat(le32(binLength), ascii('BIN\0'), new Uint8Array(binLength));
  return concat(
    ascii('glTF'),
    le32(2),
    le32(12 + 8 + padded.length + bin.length),
    le32(padded.length),
    ascii('JSON'),
    padded,
    bin,
  );
}

describe('glTF checks', () => {
  const base = { asset: { version: '2.0' } };

  it('reads the JSON chunk of a GLB', () => {
    expect(readGlbJson(glb(base, 4))).toEqual(base);
  });

  it('rejects broken GLBs', () => {
    expect(readGlbJson(ascii('glTF'))).toBeNull();
    const bytes = glb(base);
    expect(readGlbJson(bytes.subarray(0, 24))).toBeNull(); // JSON chunk cut short
    const wrongVersion = Uint8Array.from(bytes);
    wrongVersion[4] = 1;
    expect(readGlbJson(wrongVersion)).toBeNull();
    const badJson = Uint8Array.from(bytes);
    badJson[20] = 0x7b;
    badJson[21] = 0x7b;
    expect(readGlbJson(badJson)).toBeNull();
  });

  it('accepts data URIs, GLB buffers without a uri and supported required extensions', () => {
    const json = {
      ...base,
      buffers: [{ byteLength: 4, uri: 'data:application/octet-stream;base64,AAAAAA==' }, { byteLength: 4 }],
      images: [{ uri: 'data:image/png;base64,AAAA' }],
      extensionsUsed: ['KHR_draco_mesh_compression', 'SOME_VENDOR_THING'],
      extensionsRequired: ['KHR_draco_mesh_compression'],
    };
    expect(checkGltfJson(json)).toEqual({ ok: true, json });
  });

  it('flags external references', () => {
    expect(checkGltfJson({ ...base, buffers: [{ byteLength: 4, uri: 'scene.bin' }] })).toEqual({
      ok: false,
      reason: 'external-refs',
    });
    expect(checkGltfJson({ ...base, images: [{ uri: 'https://example.com/a.png' }] })).toEqual({
      ok: false,
      reason: 'external-refs',
    });
    expect(checkGltfJson({ ...base, images: [{ uri: 5 }] })).toEqual({ ok: false, reason: 'external-refs' });
  });

  it('flags unsupported required extensions by name, KTX2 included', () => {
    expect(checkGltfJson({ ...base, extensionsRequired: ['KHR_texture_basisu'] })).toEqual({
      ok: false,
      reason: 'unsupported-extension',
      extension: 'KHR_texture_basisu',
    });
    expect(checkGltfJson({ ...base, extensionsRequired: ['KHR_mesh_quantization', 'ACME_x'] })).toMatchObject({
      reason: 'unsupported-extension',
      extension: 'ACME_x',
    });
  });

  it('lets optional unknown extensions through', () => {
    expect(checkGltfJson({ ...base, extensionsUsed: ['KHR_texture_basisu', 'ACME_x'] }).ok).toBe(true);
  });

  it('flags anything that is not glTF 2.0', () => {
    for (const json of [null, [], 'x', {}, { asset: {} }, { asset: { version: '1.0' } }]) {
      expect(checkGltfJson(json)).toEqual({ ok: false, reason: 'not-gltf2' });
    }
  });
});
