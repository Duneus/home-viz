import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { components } from '../src/morph';
import { pruneSpurs, skeletonize, traceSkeleton } from '../src/stages';
import type { Mask } from '../src/types';
import { countOn, emptyMask, fillRect, maskFromRows, mulberry32 } from './helpers';

const hasFullBlock = (m: Mask): boolean => {
  for (let y = 0; y + 1 < m.height; y++) {
    for (let x = 0; x + 1 < m.width; x++) {
      if (
        m.data[y * m.width + x] &&
        m.data[y * m.width + x + 1] &&
        m.data[(y + 1) * m.width + x] &&
        m.data[(y + 1) * m.width + x + 1]
      ) {
        return true;
      }
    }
  }
  return false;
};

describe('skeletonize', () => {
  it('reduces a bar to a 1 px line along its centre', () => {
    const m = emptyMask(60, 20);
    fillRect(m, 5, 7, 55, 14); // 7 px
    const s = skeletonize(m);
    const rows = new Set<number>();
    for (let i = 0; i < s.data.length; i++) if (s.data[i]) rows.add(Math.floor(i / 60));
    expect([...rows]).toEqual([10]);
    expect(countOn(s)).toBeGreaterThanOrEqual(40);
    expect(hasFullBlock(s)).toBe(false);
  });

  it('keeps the skeleton of an empty or one-pixel mask well defined', () => {
    expect(countOn(skeletonize(emptyMask(5, 5)))).toBe(0);
    const one = emptyMask(5, 5);
    one.data[12] = 1;
    expect(countOn(skeletonize(one))).toBe(1);
  });

  it('is thin and preserves the number of components on random blob unions (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), (seed) => {
        const rnd = mulberry32(seed);
        const m = emptyMask(70, 70);
        for (let i = 0; i < 7; i++) {
          const x = Math.floor(rnd() * 55);
          const y = Math.floor(rnd() * 55);
          fillRect(m, x, y, x + 3 + Math.floor(rnd() * 12), y + 3 + Math.floor(rnd() * 12));
        }
        const s = skeletonize(m);
        const before = components(m).count;
        const after = components(s).count;
        for (let i = 0; i < s.data.length; i++) if (s.data[i] && !m.data[i]) return false;
        return before === after && !hasFullBlock(s);
      }),
      { numRuns: 60 },
    );
  });
});

describe('pruneSpurs', () => {
  it('removes a short spur that ends in a junction and keeps the long branches', () => {
    const m = emptyMask(80, 40);
    fillRect(m, 5, 18, 75, 21); // 3 px wall
    fillRect(m, 40, 10, 43, 18); // 8 px stub above the wall
    const s = skeletonize(m);
    const pruned = pruneSpurs(s, 20);
    expect(countOn(pruned)).toBeLessThan(countOn(s));
    expect(pruned.data[11 * 80 + 41]).toBe(0);
    expect(pruned.data[19 * 80 + 20]).toBe(1);
    expect(pruned.data[19 * 80 + 60]).toBe(1);
  });

  it('never deletes an isolated line, however short', () => {
    const m = emptyMask(30, 10);
    fillRect(m, 5, 5, 15, 6);
    expect(countOn(pruneSpurs(m, 40))).toBe(10);
  });
});

describe('traceSkeleton', () => {
  it('traces an L as one polyline with a bend', () => {
    const lines = traceSkeleton(maskFromRows(['#......', '#......', '#......', '#######']));
    expect(lines).toHaveLength(1);
    const pts = (lines[0] as { points: Array<{ x: number; y: number }> }).points;
    const ends = [pts[0], pts[pts.length - 1]].map((p) => `${(p as { x: number }).x},${(p as { y: number }).y}`).sort();
    expect(ends).toEqual(['0.5,0.5', '6.5,3.5']);
  });

  it('splits a T at one shared junction point', () => {
    const rows = Array.from({ length: 5 }, (_, y) => (y === 4 ? '#########' : '....#....'));
    const lines = traceSkeleton(maskFromRows(rows));
    expect(lines).toHaveLength(3);
    const junction = lines.map((l) => {
      const p = l.points;
      return [p[0], p[p.length - 1]];
    });
    const anchors = new Map<string, number>();
    for (const [a, b] of junction) {
      for (const p of [a, b] as Array<{ x: number; y: number }>) {
        const k = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
        anchors.set(k, (anchors.get(k) ?? 0) + 1);
      }
    }
    expect(Math.max(...anchors.values())).toBe(3);
  });

  it('closes a ring into one polyline and marks free ends', () => {
    const m = emptyMask(20, 20);
    fillRect(m, 4, 4, 16, 16);
    fillRect(m, 6, 6, 14, 14, 0);
    const ring = traceSkeleton(skeletonize(m));
    expect(ring).toHaveLength(1);
    const p = (ring[0] as { points: Array<{ x: number; y: number }> }).points;
    expect(p[0]).toEqual(p[p.length - 1]);

    const bar = emptyMask(30, 9);
    fillRect(bar, 2, 3, 28, 6);
    const [line] = traceSkeleton(skeletonize(bar));
    expect(line?.free).toEqual({ start: true, end: true });
  });
});
