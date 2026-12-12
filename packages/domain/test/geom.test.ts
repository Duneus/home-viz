import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  aabbOfPoints,
  aabbOverlap,
  aabbUnion,
  approxEq,
  centroid,
  clipConvexByHalfPlane,
  clipConvexBySlab,
  closestPointOnSegment,
  convexOverlapDepth,
  distanceToSegment,
  earClip,
  intersectLines,
  isConvex,
  type Obb,
  obbCorners,
  obbPenetration,
  perpLeft,
  pointInPolygon,
  projectionParameter,
  rayObb3,
  rotateDeg,
  segmentIntersection,
  signedArea,
} from '../src';
import { expectPoint, FC_RUNS } from './support';

describe('vec', () => {
  it('perpLeft is the visual left; rotation is clockwise on screen', () => {
    expect(perpLeft({ x: 1, y: 0 })).toEqual({ x: 0, y: -1 });
    // item front (0, 1) at 90 deg faces left (-1, 0) (A§4.3)
    expectPoint(rotateDeg({ x: 0, y: 1 }, 90), { x: -1, y: 0 });
    expectPoint(rotateDeg({ x: 1, y: 0 }, 90), { x: 0, y: 1 });
    expect(approxEq({ x: 1, y: 1 }, { x: 1 + 1e-7, y: 1 })).toBe(true);
    expect(approxEq({ x: 1, y: 1 }, { x: 1.01, y: 1 })).toBe(false);
  });
});

describe('segment and line', () => {
  const s = { p: { x: 0, y: 0 }, q: { x: 10, y: 0 } };
  it('projection, closest point and distance', () => {
    expect(projectionParameter(s, { x: 5, y: 3 })).toBe(0.5);
    expect(projectionParameter(s, { x: -5, y: 3 })).toBe(-0.5);
    expect(closestPointOnSegment(s, { x: 20, y: 5 })).toEqual({ x: 10, y: 0 });
    expect(distanceToSegment(s, { x: 5, y: -3 })).toBe(3);
    expect(projectionParameter({ p: s.p, q: s.p }, { x: 1, y: 1 })).toBe(0);
  });
  it('segment intersection: crossing, touching, disjoint, parallel and collinear', () => {
    expect(segmentIntersection(s, { p: { x: 5, y: -5 }, q: { x: 5, y: 5 } })).toEqual({ x: 5, y: 0 });
    expect(segmentIntersection(s, { p: { x: 10, y: 0 }, q: { x: 10, y: 5 } })).toEqual({ x: 10, y: 0 });
    expect(segmentIntersection(s, { p: { x: 11, y: -5 }, q: { x: 11, y: 5 } })).toBeNull();
    expect(segmentIntersection(s, { p: { x: 0, y: 1 }, q: { x: 10, y: 1 } })).toBeNull();
    expect(segmentIntersection(s, { p: { x: 2, y: 0 }, q: { x: 8, y: 0 } })).toBeNull();
  });
  it('infinite lines: intersection and parallel detection', () => {
    expect(
      intersectLines({ point: { x: 0, y: 0 }, dir: { x: 2, y: 0 } }, { point: { x: 3, y: -4 }, dir: { x: 0, y: 5 } }),
    ).toEqual({
      x: 3,
      y: 0,
    });
    expect(
      intersectLines({ point: { x: 0, y: 0 }, dir: { x: 1, y: 0 } }, { point: { x: 0, y: 1 }, dir: { x: -1, y: 0 } }),
    ).toBeNull();
  });
});

describe('polygon', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  it('area, centroid, containment, convexity', () => {
    expect(signedArea(square)).toBe(100);
    expect(signedArea([...square].reverse())).toBe(-100);
    expect(centroid(square)).toEqual({ x: 5, y: 5 });
    expect(
      centroid([
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ]),
    ).toEqual({ x: 2, y: 2 });
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
    expect(isConvex(square)).toBe(true);
    expect(
      isConvex([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 2, y: 2 },
        { x: 0, y: 10 },
      ]),
    ).toBe(false);
  });
  it('clips by half-plane and slab', () => {
    const half = clipConvexByHalfPlane(square, { x: 4, y: 0 }, { x: 1, y: 0 });
    expect(signedArea(half)).toBe(60);
    const slab = clipConvexBySlab(square, { x: 0, y: 0 }, { x: 1, y: 0 }, 2, 5);
    expect(signedArea(slab)).toBe(30);
    expect(clipConvexBySlab(square, { x: 0, y: 0 }, { x: 1, y: 0 }, 20, 30)).toEqual([]);
  });
  it('SAT overlap depth: known cases', () => {
    const shifted = (dx: number) => square.map((p) => ({ x: p.x + dx, y: p.y }));
    expect(convexOverlapDepth(square, shifted(7))).toBe(3);
    expect(convexOverlapDepth(square, shifted(10))).toBe(0); // touching
    expect(convexOverlapDepth(square, shifted(12))).toBe(0);
    expect(convexOverlapDepth(square, [...shifted(7)].reverse())).toBe(3); // winding independent
  });
});

describe('obb', () => {
  const box = (x: number, y: number, w: number, d: number, rot = 0): Obb => ({
    center: { x, y },
    halfW: w / 2,
    halfD: d / 2,
    rotationDeg: rot,
  });
  it('corners follow the rotation convention', () => {
    const c = obbCorners(box(0, 0, 20, 10, 90));
    // local (-10,-5) rotated 90 deg clockwise (on screen) = (5, -10)
    expectPoint(c[0], { x: 5, y: -10 });
    expectPoint(c[1], { x: 5, y: 10 });
  });
  it('penetration depth of axis-aligned and rotated boxes', () => {
    expect(obbPenetration(box(0, 0, 20, 20), box(15, 0, 20, 20))).toBeCloseTo(5);
    expect(obbPenetration(box(0, 0, 20, 20), box(20, 0, 20, 20))).toBe(0);
    expect(obbPenetration(box(0, 0, 20, 20), box(40, 0, 20, 20))).toBe(0);
    // a 45 deg square (diagonal 28.28) tip poking 2 cm into a box
    const diamond = box(0, 0, 20, 20, 45);
    expect(obbPenetration(diamond, box(14.142135623730951 + 10 - 2, 0, 20, 20))).toBeCloseTo(2, 5);
  });
  it('is symmetric and translation invariant', () => {
    const o = fc.record({
      x: fc.double({ min: -50, max: 50, noNaN: true }),
      y: fc.double({ min: -50, max: 50, noNaN: true }),
      w: fc.double({ min: 5, max: 60, noNaN: true }),
      d: fc.double({ min: 5, max: 60, noNaN: true }),
      r: fc.double({ min: 0, max: 360, noNaN: true }),
    });
    fc.assert(
      fc.property(o, o, fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), (p, q, tx, ty) => {
        const a = box(p.x, p.y, p.w, p.d, p.r);
        const b = box(q.x, q.y, q.w, q.d, q.r);
        const depth = obbPenetration(a, b);
        expect(depth).toBeCloseTo(obbPenetration(b, a), 9);
        const moved = obbPenetration(box(p.x + tx, p.y + ty, p.w, p.d, p.r), box(q.x + tx, q.y + ty, q.w, q.d, q.r));
        expect(moved).toBeCloseTo(depth, 6);
      }),
      { numRuns: FC_RUNS },
    );
  });
  it('ray-box in 3D: hit distance, miss, inside, rotation about y', () => {
    const b = {
      center: [0, 0.5, 0] as [number, number, number],
      halfSize: [0.5, 0.5, 1] as [number, number, number],
      rotationYRad: 0,
    };
    expect(rayObb3([0, 0.5, 5], [0, 0, -1], b)).toBeCloseTo(4);
    expect(rayObb3([0, 0.5, 5], [0, 0, 1], b)).toBeNull();
    expect(rayObb3([3, 0.5, 5], [0, 0, -1], b)).toBeNull();
    expect(rayObb3([0, 0.5, 0], [1, 0, 0], b)).toBe(0);
    expect(rayObb3([0, 0.5, 5], [0, 0, -2], b)).toBeCloseTo(4); // direction is normalised
    // rotated 90 deg about y: the long axis (z) now lies along x
    const turned = { ...b, rotationYRad: Math.PI / 2 };
    expect(rayObb3([5, 0.5, 0], [-1, 0, 0], turned)).toBeCloseTo(4);
    expect(rayObb3([0, 0.5, 5], [0, 0, -1], turned)).toBeCloseTo(4.5);
  });
});

describe('aabb and earClip', () => {
  it('aabb helpers', () => {
    const a = aabbOfPoints([
      { x: 1, y: 5 },
      { x: -2, y: 3 },
      { x: 4, y: -1 },
    ]);
    expect(a).toEqual({ min: { x: -2, y: -1 }, max: { x: 4, y: 5 } });
    expect(aabbOverlap(a, { min: { x: 4, y: 0 }, max: { x: 9, y: 1 } })).toBe(true);
    expect(aabbOverlap(a, { min: { x: 4.5, y: 0 }, max: { x: 9, y: 1 } })).toBe(false);
    expect(aabbOverlap(a, { min: { x: 4.5, y: 0 }, max: { x: 9, y: 1 } }, 1)).toBe(true);
    expect(aabbUnion(a, { min: { x: 0, y: 0 }, max: { x: 10, y: 1 } })).toEqual({
      min: { x: -2, y: -1 },
      max: { x: 10, y: 5 },
    });
    expect(() => aabbOfPoints([])).toThrow();
  });
  it('earClip: concave L polygon area is preserved, triangles are positive', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 10 },
      { x: 0, y: 10 },
    ];
    for (const poly of [l, [...l].reverse()]) {
      const tris = earClip(poly);
      expect(tris.length).toBeGreaterThanOrEqual(3);
      expect(tris.length).toBeLessThanOrEqual(4);
      expect(tris.reduce((s, t) => s + signedArea(t), 0)).toBeCloseTo(75);
      for (const t of tris) expect(signedArea(t)).toBeGreaterThan(0);
    }
  });
  it('earClip: star-shaped random polygons keep their area and produce positive triangles', () => {
    const star = fc.uniqueArray(
      fc.record({ k: fc.integer({ min: 0, max: 35 }), r: fc.double({ min: 20, max: 100, noNaN: true }) }),
      {
        minLength: 3,
        maxLength: 12,
        selector: (v) => v.k,
      },
    );
    fc.assert(
      fc.property(star, (spec) => {
        const sorted = [...spec].sort((p, q) => p.k - q.k);
        const poly = sorted.map((v) => ({
          x: Math.cos((v.k / 36) * 2 * Math.PI) * v.r,
          y: Math.sin((v.k / 36) * 2 * Math.PI) * v.r,
        }));
        const area = Math.abs(signedArea(poly));
        const gaps = sorted.map((v, i) => ((sorted[(i + 1) % sorted.length]?.k ?? 0) - v.k + 36) % 36 || 36);
        if (Math.max(...gaps) >= 18) return; // the origin must see every edge, else the polygon may self-intersect
        if (area < 50) return; // skip slivers: nearly collinear vertices are numerically ambiguous
        const tris = earClip(poly);
        expect(tris.reduce((sum, t) => sum + signedArea(t), 0)).toBeCloseTo(area, 3);
        for (const t of tris) expect(signedArea(t)).toBeGreaterThan(0);
      }),
      { numRuns: FC_RUNS },
    );
  });
});
