import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { closeDisk, components, dilateDisk, edt, erodeDisk, openDisk } from '../src/morph';
import type { Mask } from '../src/types';
import { countOn, emptyMask, fillRect, maskFromRows, mulberry32 } from './helpers';

/** Brute-force distance to the nearest pixel != `of`; pixels outside the image never count. */
function bruteEdt(m: Mask, of: 0 | 1): Float64Array {
  const out = new Float64Array(m.data.length);
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      let best = 1e6;
      for (let v = 0; v < m.height; v++) {
        for (let u = 0; u < m.width; u++) {
          if (m.data[v * m.width + u] !== of) best = Math.min(best, Math.hypot(u - x, v - y));
        }
      }
      out[y * m.width + x] = best;
    }
  }
  return out;
}

const randomMask = (seed: number, w: number, h: number, density: number): Mask => {
  const rnd = mulberry32(seed);
  const m = emptyMask(w, h);
  for (let i = 0; i < m.data.length; i++) m.data[i] = rnd() < density ? 1 : 0;
  return m;
};

describe('edt', () => {
  it('equals brute force on random 32x32 masks, for both polarities', () => {
    for (const [seed, density] of [
      [1, 0.5],
      [2, 0.9],
      [3, 0.1],
    ] as const) {
      const m = randomMask(seed, 32, 32, density);
      for (const of of [0, 1] as const) {
        const got = edt(m, of).data;
        const want = bruteEdt(m, of);
        for (let i = 0; i < want.length; i++) expect(got[i]).toBeCloseTo(want[i] as number, 4);
      }
    }
  });

  it('is exact on a known bar and finite when the mask has no other pixels', () => {
    const m = emptyMask(20, 9);
    fillRect(m, 0, 2, 20, 7); // 5 px bar touching both side borders
    const d = edt(m, 1);
    expect(d.data[4 * 20 + 10]).toBe(3); // centre row: background two rows away is at distance 3
    expect(d.data[2 * 20 + 10]).toBe(1);
    expect(d.data[0]).toBe(0);
    const full = edt({ width: 4, height: 4, data: new Uint8Array(16).fill(1) }, 1);
    expect(Number.isFinite(full.data[5])).toBe(true);
  });
});

describe('disk morphology', () => {
  it('erode is a subset of the mask and dilate a superset, for any radius (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), fc.double({ min: 0, max: 6, noNaN: true }), (seed, r) => {
        const m = randomMask(seed, 24, 20, 0.45);
        const e = erodeDisk(m, r).data;
        const d = dilateDisk(m, r).data;
        for (let i = 0; i < m.data.length; i++) {
          if ((e[i] as number) > (m.data[i] as number)) return false;
          if ((m.data[i] as number) > (d[i] as number)) return false;
        }
        return true;
      }),
      { numRuns: 40 },
    );
  });

  it('opening removes strokes thinner than the disk and keeps thicker bars intact', () => {
    const m = emptyMask(60, 30);
    fillRect(m, 5, 5, 55, 11); // 6 px bar
    fillRect(m, 5, 20, 55, 22); // 2 px stroke
    const o = openDisk(m, 2); // diameter 4
    expect(o.data[7 * 60 + 30]).toBe(1);
    expect(o.data[20 * 60 + 30]).toBe(0);
    expect(countOn(o)).toBeGreaterThanOrEqual(6 * 50 - 16); // only the rounded ends may be nibbled
  });

  it('closing bridges a 2 px gap between hatch strokes and leaves a wider gap', () => {
    const m = emptyMask(40, 20);
    fillRect(m, 5, 5, 35, 8);
    fillRect(m, 5, 10, 35, 13); // gap of 2 rows (8, 9)
    fillRect(m, 5, 17, 35, 20); // 4 rows away from the previous bar
    const c = closeDisk(m, 1);
    expect(c.data[8 * 40 + 20]).toBe(1);
    expect(c.data[9 * 40 + 20]).toBe(1);
    expect(c.data[15 * 40 + 20]).toBe(0);
  });

  it('radius 0 is the identity', () => {
    const m = randomMask(9, 16, 16, 0.5);
    expect(Array.from(openDisk(m, 0).data)).toEqual(Array.from(m.data));
  });
});

describe('components', () => {
  it('labels 8-connected components with bbox and area', () => {
    const m = maskFromRows(['##....#', '##..#..', '......#', '.###...']);
    const c = components(m);
    expect(c.count).toBe(5); // the 2x2 block, three isolated pixels and the bottom row
    expect(c.area.reduce((a, b) => a + b, 0)).toBe(countOn(m));
    const block = c.bbox[0];
    expect(block).toEqual({ x: 0, y: 0, width: 2, height: 2 });
    expect(c.labels[0]).toBe(0);
    expect(c.labels[2]).toBe(-1);
  });

  it('joins diagonal neighbours', () => {
    const m = maskFromRows(['#..', '.#.', '..#']);
    expect(components(m).count).toBe(1);
  });
});
