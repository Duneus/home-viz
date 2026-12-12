// Generates the plan images of the E2E suite into e2e/fixtures/files/ (committed output, A§9.7).
// Run: pnpm --filter @hvm/e2e exec tsx fixtures/make-plans.ts
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const OUT = path.join(import.meta.dirname, 'files');

/** The wall the calibration specs measure: 600 px between its two end points, "really" 500 cm. */
export const KNOWN_WALL = { a: { x: 200, y: 150 }, b: { x: 800, y: 150 }, lengthPx: 600, lengthCm: 500 } as const;

interface Canvas {
  png: PNG;
  fill(x: number, y: number, w: number, h: number, shade: number): void;
}

function canvas(width: number, height: number, shade = 255): Canvas {
  const png = new PNG({ width, height, colorType: 2 });
  png.data.fill(shade);
  const fill = (x: number, y: number, w: number, h: number, s: number) => {
    for (let yy = Math.max(0, Math.round(y)); yy < Math.min(height, Math.round(y + h)); yy++) {
      for (let xx = Math.max(0, Math.round(x)); xx < Math.min(width, Math.round(x + w)); xx++) {
        const i = (yy * width + xx) * 4;
        png.data[i] = png.data[i + 1] = png.data[i + 2] = s;
        png.data[i + 3] = 255;
      }
    }
  };
  return { png, fill };
}

/** A small deterministic PRNG, so regenerating the fixtures yields identical bytes. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clean, filled-wall plan: a room with a partition, 1000 x 700 px; its top wall is `KNOWN_WALL`. */
function cleanPlan(): PNG {
  const { png, fill } = canvas(1000, 700);
  const t = 10; // wall thickness in px
  const { a, b } = KNOWN_WALL;
  fill(a.x - t / 2, a.y - t / 2, b.x - a.x + t, t, 30); // top
  fill(a.x - t / 2, 550 - t / 2, b.x - a.x + t, t, 30); // bottom (with a gap for a door)
  fill(a.x - t / 2, a.y - t / 2, t, 400 + t, 30); // left
  fill(b.x - t / 2, a.y - t / 2, t, 400 + t, 30); // right
  fill(500 - t / 2, a.y, t, 200, 30); // partition
  for (let x = 220; x < 780; x += 14) fill(x, 300, 6, 1, 150); // a dashed furniture line, so the plan is not only walls
  return png;
}

/** Noise with no walls in it (the Failed detection path, WP-21). */
function noisePlan(): PNG {
  const { png } = canvas(640, 480);
  const random = mulberry32(7);
  for (let i = 0; i < png.data.length; i += 4) {
    const v = Math.floor(random() * 256);
    png.data[i] = png.data[i + 1] = png.data[i + 2] = v;
    png.data[i + 3] = 255;
  }
  return png;
}

/** 600 x 1000 stored, EXIF orientation 6 (rotate 90 degrees clockwise): shown as 1000 x 600. Red marks the stored top. */
function exifJpeg(): Buffer {
  const width = 600;
  const height = 1000;
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const wall = x < 12 || x >= width - 12 || y < 12 || y >= height - 12;
      const top = y < 60 && x > 100 && x < 500;
      data[i] = top ? 220 : wall ? 30 : 255;
      data[i + 1] = top ? 30 : wall ? 30 : 255;
      data[i + 2] = top ? 30 : wall ? 30 : 255;
    }
  }
  const encoded = jpeg.encode({ data, width, height }, 85).data;
  const exif = Buffer.from([
    0xff,
    0xe1,
    0x00,
    0x22, // APP1, length 34
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // "Exif\0\0"
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08, // TIFF header, big endian, IFD0 at 8
    0x00,
    0x01, // one entry
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x06,
    0x00,
    0x00, // Orientation = 6
    0x00,
    0x00,
    0x00,
    0x00, // no next IFD
  ]);
  return Buffer.concat([encoded.subarray(0, 2), exif, encoded.subarray(2)]);
}

function write(name: string, bytes: Buffer): void {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), bytes);
  console.log(`${name}: ${bytes.length} bytes`);
}

const clean = cleanPlan();
write('plan-clean.png', PNG.sync.write(clean, { colorType: 2, deflateLevel: 9 }));
write(
  'plan-clean.json',
  Buffer.from(
    `${JSON.stringify(
      {
        widthPx: clean.width,
        heightPx: clean.height,
        knownWall: KNOWN_WALL,
        cmPerPx: KNOWN_WALL.lengthCm / KNOWN_WALL.lengthPx,
        note: 'Calibrate between knownWall.a and knownWall.b with 500 cm; 1 px = 0.8333 cm afterwards.',
      },
      null,
      2,
    )}\n`,
  ),
);
write('plan-noise.png', PNG.sync.write(noisePlan(), { colorType: 0, inputColorType: 6, inputHasAlpha: true }));
write('plan-exif6.jpg', exifJpeg());
