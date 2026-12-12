import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Box3Like,
  normalizationTransform,
  ORIENTATIONS,
  prefillDims,
  type Quat,
  rotateOrientation,
  snapToOrientation,
} from '../src';

const S = Math.SQRT1_2;
const key = (q: Quat) => q.join(',');
const axes = ['x', 'y', 'z'] as const;
const dirs = [1, -1] as const;

/** Rotate v by unit quaternion q (x, y, z, w). */
function rotate(q: Quat, v: [number, number, number]): [number, number, number] {
  const [qx, qy, qz, qw] = q;
  const [x, y, z] = v;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}

describe('ORIENTATIONS', () => {
  it('has 24 unique unit quaternions, identity first, exact components', () => {
    expect(ORIENTATIONS).toHaveLength(24);
    expect(ORIENTATIONS[0]).toEqual([0, 0, 0, 1]);
    expect(new Set(ORIENTATIONS.map(key)).size).toBe(24);
    for (const q of ORIENTATIONS) {
      expect(Math.hypot(...q)).toBeCloseTo(1, 12);
      for (const c of q) expect([0, 0.5, S, 1]).toContain(Math.abs(c));
      expect(Object.is(q[0], -0) || Object.is(q[1], -0) || Object.is(q[2], -0) || Object.is(q[3], -0)).toBe(false);
    }
  });

  it('they are 24 distinct rotation matrices (no q / -q duplicates) that map axes to axes', () => {
    const mats = new Set<string>();
    for (const q of ORIENTATIONS) {
      const cols = (
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ] as [number, number, number][]
      ).map((e) => rotate(q, e).map((c) => Math.round(c)));
      mats.add(JSON.stringify(cols));
      for (const c of cols) expect(c.map(Math.abs).sort()).toEqual([0, 0, 1]);
    }
    expect(mats.size).toBe(24);
  });
});

describe('rotateOrientation', () => {
  it('X/Y/Z buttons from identity give the expected quaternions', () => {
    expect(rotateOrientation([0, 0, 0, 1], 'x', 1)).toEqual([S, 0, 0, S]);
    expect(rotateOrientation([0, 0, 0, 1], 'y', 1)).toEqual([0, S, 0, S]);
    expect(rotateOrientation([0, 0, 0, 1], 'z', 1)).toEqual([0, 0, S, S]);
    expect(rotateOrientation([0, 0, 0, 1], 'x', -1)).toEqual([-S, 0, 0, S]);
    expect(rotateOrientation([0, 0, 0, 1], 'y', -1)).toEqual([0, -S, 0, S]);
    expect(rotateOrientation([0, 0, 0, 1], 'z', -1)).toEqual([0, 0, -S, S]);
  });

  it('rotates about WORLD axes: +90 about x then +90 about y sends +z (front) to +x... in world order', () => {
    const q = rotateOrientation(rotateOrientation([0, 0, 0, 1], 'x', 1), 'y', 1);
    // x-rotation first: +z -> -y; then y-rotation: -y stays -y
    const front = rotate(q, [0, 0, 1]).map(Math.round);
    expect(front).toEqual([0, -1, 0]);
    // the world-axis order matters: y first then x gives a different orientation
    const other = rotateOrientation(rotateOrientation([0, 0, 0, 1], 'y', 1), 'x', 1);
    expect(key(other)).not.toBe(key(q));
  });

  it('four presses about one axis return to identity; a press and its inverse cancel', () => {
    for (const axis of axes) {
      let q: Quat = [0, 0, 0, 1];
      for (let i = 0; i < 4; i++) q = rotateOrientation(q, axis, 1);
      expect(q).toEqual([0, 0, 0, 1]);
      for (const start of ORIENTATIONS) {
        expect(rotateOrientation(rotateOrientation(start, axis, 1), axis, -1)).toEqual(start);
      }
    }
  });

  it('closure (property): any button sequence stays inside ORIENTATIONS, and every orientation is reachable', () => {
    const members = new Set(ORIENTATIONS.map(key));
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constantFrom(...axes), fc.constantFrom(...dirs)), { maxLength: 60 }),
        (presses) => {
          let q: Quat = [0, 0, 0, 1];
          for (const [axis, dir] of presses) {
            q = rotateOrientation(q, axis, dir);
            expect(members.has(key(q))).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
    const reached = new Set<string>([key([0, 0, 0, 1])]);
    const queue: Quat[] = [[0, 0, 0, 1]];
    while (queue.length > 0) {
      const q = queue.pop() as Quat;
      for (const axis of axes) {
        for (const dir of dirs) {
          const next = rotateOrientation(q, axis, dir);
          if (!reached.has(key(next))) {
            reached.add(key(next));
            queue.push(next);
          }
        }
      }
    }
    expect(reached.size).toBe(24);
  });

  it('accepts either sign of an orientation (q and -q are the same rotation)', () => {
    for (const q of ORIENTATIONS) {
      const neg: Quat = [-q[0], -q[1], -q[2], -q[3]];
      expect(rotateOrientation(neg, 'y', 1)).toEqual(rotateOrientation(q, 'y', 1));
    }
  });
});

describe('snapToOrientation', () => {
  it('maps every member (and its negation) to itself', () => {
    for (const q of ORIENTATIONS) {
      expect(snapToOrientation(q)).toEqual(q);
      expect(snapToOrientation([-q[0], -q[1], -q[2], -q[3]])).toEqual(q);
    }
  });

  it('kills float drift and unnormalised input', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ORIENTATIONS),
        fc.array(fc.double({ min: -1e-3, max: 1e-3, noNaN: true }), { minLength: 4, maxLength: 4 }),
        fc.double({ min: 0.5, max: 3, noNaN: true }),
        (q, noise, k) => {
          const drifted = q.map((c, i) => (c + (noise[i] as number)) * k) as Quat;
          expect(snapToOrientation(drifted)).toEqual(q);
        },
      ),
    );
  });

  it('falls back to identity for zero or non-finite input', () => {
    expect(snapToOrientation([0, 0, 0, 0])).toEqual([0, 0, 0, 1]);
    expect(snapToOrientation([Number.NaN, 0, 0, 1])).toEqual([0, 0, 0, 1]);
  });
});

/** Apply an orientation to a box's 8 corners, then the normalization; return the resulting AABB. */
function orientedBox(q: Quat, size: [number, number, number], offset: [number, number, number]): Box3Like {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const sx of [0, 1]) {
    for (const sy of [0, 1]) {
      for (const sz of [0, 1]) {
        const p = rotate(q, [offset[0] + sx * size[0], offset[1] + sy * size[1], offset[2] + sz * size[2]]);
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i] as number, p[i] as number);
          max[i] = Math.max(max[i] as number, p[i] as number);
        }
      }
    }
  }
  return { min, max };
}

describe('normalizationTransform', () => {
  const apply = (box: Box3Like, t: { translate: number[]; scale: number[] }): Box3Like => {
    const f = (v: number[]) => v.map((c, i) => (c + (t.translate[i] as number)) * (t.scale[i] as number));
    return { min: f(box.min) as Box3Like['min'], max: f(box.max) as Box3Like['max'] };
  };

  it('example: a 2 x 1 x 4 m model at an offset becomes W x H x D, centred, min y = 0', () => {
    const box: Box3Like = { min: [1, 3, -4], max: [3, 4, 0] };
    const t = normalizationTransform(box, { widthCm: 100, heightCm: 50, depthCm: 200 });
    expect(t.translate).toEqual([-2, -3, 2]);
    expect(t.scale).toEqual([0.5, 0.5, 0.5]);
    expect(apply(box, t)).toEqual({ min: [-0.5, 0, -1], max: [0.5, 0.5, 1] });
  });

  it('flat model (zero Y extent) gets finite scale 1 on that axis', () => {
    const box: Box3Like = { min: [-1, 0.2, -0.5], max: [1, 0.2, 0.5] };
    const t = normalizationTransform(box, { widthCm: 200, heightCm: 1, depthCm: 140 });
    expect(t.scale).toEqual([1, 1, 1.4]);
    expect(t.translate[1]).toBeCloseTo(-0.2, 12);
    for (const c of [...t.translate, ...t.scale]) expect(Number.isFinite(c)).toBe(true);
    const out = apply(box, t);
    expect(out.min[1]).toBeCloseTo(0, 12);
    expect(out.max[1]).toBeCloseTo(0, 12);
  });

  it('an extent just under 1e-4 m is treated as flat, just over is scaled', () => {
    const dims = { widthCm: 100, heightCm: 100, depthCm: 100 };
    expect(normalizationTransform({ min: [0, 0, 0], max: [1, 0.99e-4, 1] }, dims).scale[1]).toBe(1);
    expect(normalizationTransform({ min: [0, 0, 0], max: [1, 1.01e-4, 1] }, dims).scale[1]).toBeCloseTo(1 / 1.01e-4, 3);
  });

  it('a fully degenerate box (a point) is finite', () => {
    const t = normalizationTransform({ min: [2, 2, 2], max: [2, 2, 2] }, { widthCm: 50, heightCm: 50, depthCm: 50 });
    expect(t.scale).toEqual([1, 1, 1]);
    expect(t.translate).toEqual([-2, -2, -2]);
  });

  it('property: for any orientation, box and dims the normalized box is exactly W x H x D, centred, min y = 0', () => {
    const size = fc.double({ min: 0.01, max: 50, noNaN: true });
    const off = fc.double({ min: -100, max: 100, noNaN: true });
    fc.assert(
      fc.property(
        fc.constantFrom(...ORIENTATIONS),
        fc.tuple(size, size, size),
        fc.tuple(off, off, off),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 1, max: 500, noNaN: true }),
        (q, sz, o, widthCm, depthCm, heightCm) => {
          const box = orientedBox(q, sz, o);
          const t = normalizationTransform(box, { widthCm, depthCm, heightCm });
          const out = apply(box, t);
          const tol = 1e-9;
          expect((out.max[0] - out.min[0]) * 100).toBeCloseTo(widthCm, 6);
          expect((out.max[1] - out.min[1]) * 100).toBeCloseTo(heightCm, 6);
          expect((out.max[2] - out.min[2]) * 100).toBeCloseTo(depthCm, 6);
          expect(Math.abs(out.min[0] + out.max[0])).toBeLessThan(tol * 1e3);
          expect(Math.abs(out.min[2] + out.max[2])).toBeLessThan(tol * 1e3);
          expect(Math.abs(out.min[1])).toBeLessThan(tol * 1e3);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('property: zero-extent axes never produce Infinity or NaN, and non-flat axes still hit the target', () => {
    const flatOrSize = fc.oneof(fc.constant(0), fc.double({ min: 0.01, max: 20, noNaN: true }));
    fc.assert(
      fc.property(
        fc.tuple(flatOrSize, flatOrSize, flatOrSize),
        fc.tuple(
          fc.double({ min: -5, max: 5, noNaN: true }),
          fc.double({ min: -5, max: 5, noNaN: true }),
          fc.double({ min: -5, max: 5, noNaN: true }),
        ),
        (ext, o) => {
          const box: Box3Like = {
            min: [o[0], o[1], o[2]],
            max: [o[0] + ext[0], o[1] + ext[1], o[2] + ext[2]],
          };
          const t = normalizationTransform(box, { widthCm: 120, depthCm: 80, heightCm: 40 });
          for (const c of [...t.translate, ...t.scale]) expect(Number.isFinite(c)).toBe(true);
          const targets = [1.2, 0.4, 0.8];
          for (let i = 0; i < 3; i++) {
            if ((ext[i] as number) === 0) expect(t.scale[i]).toBe(1);
            else expect((ext[i] as number) * (t.scale[i] as number)).toBeCloseTo(targets[i] as number, 9);
          }
        },
      ),
    );
  });
});

describe('prefillDims', () => {
  it('prefills W x D x H from the oriented box x 100 (X -> W, Y -> H, Z -> D)', () => {
    expect(prefillDims({ min: [0, 0, 0], max: [0.8, 0.9, 0.85] })).toEqual({
      widthCm: 80,
      heightCm: 90,
      depthCm: 85,
      implausible: false,
    });
    expect(prefillDims({ min: [-1, 2, 3], max: [0.2, 3.5, 3.3] })).toMatchObject({
      widthCm: 120,
      heightCm: 150,
      depthCm: 30,
      implausible: false,
    });
  });

  it('boundaries: exactly 20 m and exactly 1 cm are plausible', () => {
    expect(prefillDims({ min: [0, 0, 0], max: [20, 1, 1] }).implausible).toBe(false);
    expect(prefillDims({ min: [0, 0, 0], max: [0.01, 0.01, 0.01] }).implausible).toBe(false);
  });

  it('longest side over 20 m -> keep ratios, longest = 100 cm', () => {
    expect(prefillDims({ min: [0, 0, 0], max: [50, 25, 10] })).toEqual({
      widthCm: 100,
      heightCm: 50,
      depthCm: 20,
      implausible: true,
    });
  });

  it('longest side under 1 cm (a model in the wrong unit) -> keep ratios, longest = 100 cm', () => {
    const r = prefillDims({ min: [0, 0, 0], max: [0.004, 0.002, 0.001] });
    expect(r.implausible).toBe(true);
    expect(r.widthCm).toBe(100);
    expect(r.heightCm).toBe(50);
    expect(r.depthCm).toBe(25);
  });

  it('an empty or non-finite box is implausible and yields valid dimensions', () => {
    for (const box of [
      { min: [0, 0, 0], max: [0, 0, 0] },
      { min: [0, 0, 0], max: [Number.NaN, 1, 1] },
    ] as Box3Like[]) {
      const r = prefillDims(box);
      expect(r).toEqual({ widthCm: 100, heightCm: 100, depthCm: 100, implausible: true });
    }
  });

  it('a flat model (zero height) is clamped to a valid H of 1 cm', () => {
    expect(prefillDims({ min: [0, 0, 0], max: [2, 0, 1.4] })).toEqual({
      widthCm: 200,
      heightCm: 1,
      depthCm: 140,
      implausible: false,
    });
  });

  it('property: always inside the item ranges and finite', () => {
    const c = fc.double({ min: -1e3, max: 1e3, noNaN: true });
    const e = fc.double({ min: 0, max: 1e3, noNaN: true });
    fc.assert(
      fc.property(fc.tuple(c, c, c), fc.tuple(e, e, e), (o, ext) => {
        const r = prefillDims({ min: o, max: [o[0] + ext[0], o[1] + ext[1], o[2] + ext[2]] });
        expect(r.widthCm).toBeGreaterThanOrEqual(10);
        expect(r.widthCm).toBeLessThanOrEqual(2000);
        expect(r.depthCm).toBeGreaterThanOrEqual(10);
        expect(r.depthCm).toBeLessThanOrEqual(2000);
        expect(r.heightCm).toBeGreaterThanOrEqual(1);
        expect(r.heightCm).toBeLessThanOrEqual(500);
      }),
    );
  });
});
