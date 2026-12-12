// Writes the files the import must refuse into e2e/fixtures/files/ (A§9.7):
//   not-image.png     plain text with a .png name (unsupported)
//   truncated.png     a valid PNG header with the pixel data cut off (cannot be decoded)
//   huge-header.png   a valid IHDR that claims 20000 x 20000 px (400 MP) with a tiny body (over the 150 MP limit)
// Run: pnpm --filter @hvm/e2e exec tsx fixtures/make-bad-files.ts
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PNG } from 'pngjs';

const OUT = path.join(import.meta.dirname, 'files');
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function hugeHeader(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  const idat = zlib.deflateSync(Buffer.alloc(1)); // one scanline's worth of nothing: far too little for 20000 x 20000
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/** A 400 x 300 PNG with some texture, cut off in the middle of its pixel data. */
function truncatedPng(): Buffer {
  const png = new PNG({ width: 400, height: 300, colorType: 2 });
  for (let i = 0; i < png.data.length; i += 4) {
    const v = ((i / 4) * 2654435761) >>> 24; // a cheap hash: texture that does not compress away
    png.data[i] = png.data[i + 1] = png.data[i + 2] = v;
    png.data[i + 3] = 255;
  }
  const whole = PNG.sync.write(png, { colorType: 2, deflateLevel: 1 });
  return whole.subarray(0, Math.floor(whole.length * 0.45));
}

function write(name: string, bytes: Buffer): void {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), bytes);
  console.log(`${name}: ${bytes.length} bytes`);
}

write('not-image.png', Buffer.from('This is a text file, not a floor plan.\nIt only pretends to be a PNG.\n'));
write('truncated.png', truncatedPng());
write('huge-header.png', hugeHeader(20_000, 20_000));
