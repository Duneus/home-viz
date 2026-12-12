import { describe, expect, it } from 'vitest';
import { runDetection } from '../src';
import { pairBands } from '../src/stages';
import type { RgbaImage } from '../src/types';
import { emptyMask, fillRect, inputFor, sanityApartment } from './helpers';

describe('pairBands (R-68)', () => {
  const t = { minCm: 5, maxCm: 50 };

  it('fills the band between two long parallel lines, whatever is drawn inside it', () => {
    const m = emptyMask(300, 100);
    fillRect(m, 20, 30, 280, 31); // two 1 px lines 12 px (18 cm) apart
    fillRect(m, 20, 42, 280, 43);
    for (let x = 30; x < 270; x += 9) fillRect(m, x, 32, x + 1, 42); // coarse hatch strokes inside
    const b = pairBands(m, 1.5, t);
    for (const y of [30, 36, 42]) expect(b.data[y * 300 + 150]).toBe(1);
    expect(b.data[10 * 300 + 150]).toBe(0);
    expect(b.data[60 * 300 + 150]).toBe(0);
  });

  it('does not pair lines that are too far apart or too short', () => {
    const far = emptyMask(300, 200);
    fillRect(far, 20, 30, 280, 31);
    fillRect(far, 20, 130, 280, 131); // 100 px = 150 cm apart
    const farBands = pairBands(far, 1.5, t);
    expect(farBands.data[80 * 300 + 150]).toBe(0);

    const short = emptyMask(300, 100);
    fillRect(short, 20, 30, 70, 31); // 50 px = 75 cm long
    fillRect(short, 20, 42, 70, 43);
    expect(pairBands(short, 1.5, t).data[36 * 300 + 40]).toBe(0);
  });
});

/** The sanity apartment drawn as double lines: only the boundary pixels of every ink shape stay. */
function outlined(img: RgbaImage): RgbaImage {
  const { width: w, height: h } = img;
  const ink = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && img.data[(y * w + x) * 4] === 0;
  const data = new Uint8ClampedArray(img.data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink(x, y)) continue;
      const edge = !ink(x - 1, y) || !ink(x + 1, y) || !ink(x, y - 1) || !ink(x, y + 1);
      if (!edge) data.set([255, 255, 255, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

describe('outlined walls through runDetection', () => {
  const fx = sanityApartment();
  const img = outlined(fx.image);

  it('style "outlined" recovers the walls of a double-line plan', () => {
    const r = runDetection(inputFor(img, fx.cmPerPx, { style: 'outlined' }));
    expect(r.outcome).not.toBe('failed');
    const long = r.walls.filter((w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 300);
    // the bottom wall (y = 720 cm, 20 cm thick), the left and right walls and the partitions
    expect(long.length).toBeGreaterThanOrEqual(4);
    const bottom = r.walls.find((w) => Math.abs(w.a.y - 720) < 8 && Math.abs(w.b.y - 720) < 8);
    expect(bottom).toBeDefined();
    expect(Math.abs((bottom?.thicknessCm ?? 0) - 19.5)).toBeLessThan(6);
  });

  it('auto falls back to the outlined reading when the filled one fails, and never does so for filled plans', () => {
    const auto = runDetection(inputFor(img, fx.cmPerPx));
    expect(auto.outcome).not.toBe('failed');
    expect(auto.walls.length).toBeGreaterThanOrEqual(4);
    const filled = runDetection(inputFor(fx.image, fx.cmPerPx));
    expect(filled.outcome).toBe('good');
    expect(filled.walls).toHaveLength(6);
  });
});
