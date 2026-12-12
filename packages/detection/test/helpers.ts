import type { DetectionInput, DetectionParams, GrayImage, Mask, RgbaImage } from '../src/types';

/** Tiny deterministic PRNG for hand-built fuzz buffers. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const emptyMask = (width: number, height: number): Mask => ({
  width,
  height,
  data: new Uint8Array(width * height),
});

/** Fills [x0, x1) x [y0, y1). */
export function fillRect(m: Mask, x0: number, y0: number, x1: number, y1: number, v = 1): void {
  for (let y = Math.max(0, y0); y < Math.min(m.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(m.width, x1); x++) m.data[y * m.width + x] = v;
  }
}

/** Thick line (round-ish brush) for diagonal fixtures. */
export function drawLine(m: Mask, x0: number, y0: number, x1: number, y1: number, thickness: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0);
  const r = thickness / 2;
  for (let s = 0; s <= l * 2; s++) {
    const cx = x0 + ((x1 - x0) * s) / (l * 2);
    const cy = y0 + ((y1 - y0) * s) / (l * 2);
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r && x >= 0 && y >= 0 && x < m.width && y < m.height) {
          m.data[y * m.width + x] = 1;
        }
      }
    }
  }
}

export const countOn = (m: Mask): number => m.data.reduce((s, v) => s + v, 0);

export function maskFromRows(rows: string[]): Mask {
  const m = emptyMask(rows[0]?.length ?? 0, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) m.data[y * m.width + x] = row[x] === '#' ? 1 : 0;
  });
  return m;
}

export function grayFrom(width: number, height: number, fn: (x: number, y: number) => number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = fn(x, y);
  return { width, height, data };
}

export function rgbaFromGray(g: GrayImage): RgbaImage {
  const data = new Uint8ClampedArray(g.width * g.height * 4);
  for (let i = 0; i < g.data.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g.data[i] as number;
    data[i * 4 + 3] = 255;
  }
  return { width: g.width, height: g.height, data };
}

/** Ink mask (1 = ink) drawn as black on white. */
export const rgbaFromMask = (m: Mask, ink = 0, paper = 255): RgbaImage =>
  rgbaFromGray({ width: m.width, height: m.height, data: m.data.map((v) => (v ? ink : paper)) });

export const defaultParams = (
  img: { width: number; height: number },
  over: Partial<DetectionParams> = {},
): DetectionParams => ({
  roiPx: { x: 0, y: 0, width: img.width, height: img.height },
  colorSamples: [],
  sensitivity: 0,
  minThicknessCm: 5,
  maxThicknessCm: 50,
  style: 'auto',
  ...over,
});

export const inputFor = (img: RgbaImage, cmPerPx: number, over: Partial<DetectionParams> = {}): DetectionInput => ({
  roiImage: img,
  cmPerPx,
  params: defaultParams(img, over),
});

/**
 * The local sanity fixture: a 9 x 6 m apartment at 1.5 cm/px with 20 cm outer walls, a 10 cm vertical partition with
 * a 90 cm door gap and a 10 cm horizontal partition, plus a window gap in the bottom wall, text-like strokes, a
 * dimension line and a door arc. Ground truth centre-lines are in world cm.
 */
export function sanityApartment(): {
  image: RgbaImage;
  cmPerPx: number;
  walls: Array<{ a: { x: number; y: number }; b: { x: number; y: number }; thicknessCm: number }>;
  openings: Array<{ centre: { x: number; y: number }; widthCm: number }>;
} {
  const cm = 1.5;
  const m = emptyMask(760, 560);
  const T1 = 13; // 20 cm
  const T2 = 7; // 10 cm (about)
  const L = 100;
  const R = 700;
  const Tp = 80;
  const B = 480;
  const hl = Math.floor(T1 / 2);
  fillRect(m, L - hl, Tp - hl, R + hl + 1, Tp + hl + 1); // top
  fillRect(m, L - hl, B - hl, 500, B + hl + 1); // bottom, left of window gap
  fillRect(m, 553, B - hl, R + hl + 1, B + hl + 1); // bottom, right of window gap
  fillRect(m, L - hl, Tp - hl, L + hl + 1, B + hl + 1); // left
  fillRect(m, R - hl, Tp - hl, R + hl + 1, B + hl + 1); // right
  const hp = Math.floor(T2 / 2);
  fillRect(m, 400 - hp, Tp, 400 + hp + 1, 350); // vertical partition above the door gap
  fillRect(m, 400 - hp, 410, 400 + hp + 1, B); // ... and below it
  fillRect(m, L, 280 - hp, 400, 280 + hp + 1); // horizontal partition
  // clutter: text-like strokes, dimension line with ticks, a door arc
  for (let i = 0; i < 12; i++) fillRect(m, 130 + i * 7, 520, 133 + i * 7, 534);
  fillRect(m, 100, 40, 701, 42);
  fillRect(m, 100, 34, 102, 48);
  fillRect(m, 699, 34, 701, 48);
  for (let a = 0; a <= 90; a += 2) {
    const x = Math.round(400 + 60 * Math.cos((a * Math.PI) / 180));
    const y = Math.round(350 + 60 * Math.sin((a * Math.PI) / 180));
    fillRect(m, x, y, x + 2, y + 2);
  }
  const w = (ax: number, ay: number, bx: number, by: number, t: number) => ({
    a: { x: ax * cm, y: ay * cm },
    b: { x: bx * cm, y: by * cm },
    thicknessCm: t * cm,
  });
  return {
    image: rgbaFromMask(m),
    cmPerPx: cm,
    walls: [
      w(L, Tp, R, Tp, T1),
      w(L, B, R, B, T1),
      w(L, Tp, L, B, T1),
      w(R, Tp, R, B, T1),
      w(400, Tp, 400, B, T2),
      w(L, 280, 400, 280, T2),
    ],
    openings: [
      { centre: { x: 400 * cm, y: 380 * cm }, widthCm: 60 * cm },
      { centre: { x: 526.5 * cm, y: B * cm }, widthCm: 53 * cm },
    ],
  };
}
