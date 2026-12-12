import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clearSpan,
  clearSpanOf,
  computeWallGeometry,
  type Id,
  type Opening,
  pointInPolygon,
  signedArea,
  type Vec2,
  type Wall,
  type WallGeometry,
  type WallSolid,
} from '../src';
import { arbitraries, assertDocInvariants } from '../src/testing';
import { FC_RUNS, PROP_TIMEOUT_MS } from './support';

const runs = { numRuns: FC_RUNS };

function allNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) for (const v of value) allNumbers(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) allNumbers(v, out);
  return out;
}

/** Independent of the implementation: all turns have the same sign (collinear tolerated). */
function convex(poly: readonly Vec2[]): boolean {
  let pos = false;
  let neg = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Vec2;
    const b = poly[(i + 1) % poly.length] as Vec2;
    const c = poly[(i + 2) % poly.length] as Vec2;
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cr > 1e-6) pos = true;
    if (cr < -1e-6) neg = true;
  }
  return !(pos && neg);
}

function checkSolid(s: WallSolid): void {
  expect(allNumbers(s).every(Number.isFinite)).toBe(true);
  expect(s.clearLengthCm).toBeGreaterThanOrEqual(0);
  expect(s.clearLengthCm).toBeLessThanOrEqual(s.lengthCm + 1e-9);
  if (s.degenerate) {
    expect([s.pieces.length, s.faces.length, s.blockers.length]).toEqual([0, 0, 0]);
    return;
  }
  for (const p of s.pieces) expect(signedArea(p)).toBeGreaterThan(0);
  for (const b of s.blockers) {
    expect(signedArea(b.polygon)).toBeGreaterThan(0);
    expect(convex(b.polygon)).toBe(true);
  }
  for (const f of s.faces) {
    // outward: just outside the face is not in the outline, just inside is
    const mid = { x: (f.p.x + f.q.x) / 2, y: (f.p.y + f.q.y) / 2 };
    expect(Math.hypot(f.normal.x, f.normal.y)).toBeCloseTo(1, 9);
    if (Math.hypot(f.q.x - f.p.x, f.q.y - f.p.y) < 1) continue; // slivers next to sharp corners make the 0.01 cm probe ambiguous
    const out = { x: mid.x + f.normal.x * 0.01, y: mid.y + f.normal.y * 0.01 };
    const inn = { x: mid.x - f.normal.x * 0.01, y: mid.y - f.normal.y * 0.01 };
    expect(pointInPolygon(out, s.outline)).toBe(false);
    expect(pointInPolygon(inn, s.outline)).toBe(true);
  }
}

function checkGeometry(geo: WallGeometry): void {
  for (const s of Object.values(geo.solids)) checkSolid(s);
  expect(allNumbers([geo.bounds, geo.faces, geo.blockers]).every(Number.isFinite)).toBe(true);
}

/** Number of lattice samples (irrational step and offsets, so none sits on a shared boundary) inside both polygons. */
function overlapSamples(a: readonly Vec2[], b: readonly Vec2[]): number {
  const xs = [...a, ...b].map((p) => p.x);
  const ys = [...a, ...b].map((p) => p.y);
  const lo = (poly: readonly Vec2[], k: 'x' | 'y') => Math.min(...poly.map((p) => p[k]));
  const hi = (poly: readonly Vec2[], k: 'x' | 'y') => Math.max(...poly.map((p) => p[k]));
  const x0 = Math.max(lo(a, 'x'), lo(b, 'x'));
  const x1 = Math.min(hi(a, 'x'), hi(b, 'x'));
  const y0 = Math.max(lo(a, 'y'), lo(b, 'y'));
  const y1 = Math.min(hi(a, 'y'), hi(b, 'y'));
  if (x0 >= x1 || y0 >= y1 || xs.length === 0 || ys.length === 0) return 0;
  const step = 0.6180339887;
  let n = 0;
  for (let x = x0 + 0.1234567; x < x1; x += step) {
    for (let y = y0 + 0.2718281; y < y1; y += step) {
      const p = { x, y };
      if (pointInPolygon(p, a) && pointInPolygon(p, b)) n++;
    }
  }
  return n;
}

function pairs<T>(list: T[]): [T, T][] {
  const out: [T, T][] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) out.push([list[i] as T, list[j] as T]);
  return out;
}

/** Within ~1 deg of collinear (or parallel): the join uses butt caps, not mitres. */
function nearParallel(a: WallSolid, b: WallSolid): boolean {
  return Math.abs(a.dir.x * b.dir.y - a.dir.y * b.dir.x) < 0.02;
}

const close = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) <= 1e-6 && Math.abs(a.y - b.y) <= 1e-6;

describe('solids of random nodes (2-4 walls, >= 15 deg apart, t in [5, 50])', () => {
  it(
    'long walls: finite, convex blockers, shared cap corners, no overlap',
    () => {
      fc.assert(
        fc.property(arbitraries.nodeWalls(), ({ walls, point }) => {
          const geo = computeWallGeometry(walls, {});
          checkGeometry(geo);
          const live = Object.values(geo.solids).filter((s) => !s.degenerate);
          for (const [a, b] of pairs(live)) {
            if (nearParallel(a, b)) continue; // butt caps of a near-collinear pair are not exact mitres (A§4.4 step 3)
            expect(overlapSamples(a.outline, b.outline)).toBe(0);
          }
          if (
            Object.keys(walls).length === 2 &&
            live.length === 2 &&
            !nearParallel(live[0] as WallSolid, live[1] as WallSolid)
          ) {
            const [a, b] = live as [WallSolid, WallSolid];
            const shared = a.outline.filter((p) => b.outline.some((q) => close(p, q)));
            expect(shared.length).toBe(2); // inner and outer mitre corner
          }
          for (const s of live) {
            // the cap reaches the node or its corner points: every solid has a vertex near the node region
            expect(Math.min(...s.outline.map((p) => Math.hypot(p.x - point.x, p.y - point.y)))).toBeLessThan(400);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'adjacent walls of a node share their corner point (no gap)',
    () => {
      fc.assert(
        fc.property(arbitraries.nodeWalls({ minArms: 3 }), ({ walls, point }) => {
          const geo = computeWallGeometry(walls, {});
          const live = Object.values(geo.solids).filter((s) => !s.degenerate);
          const ang = (s: WallSolid) => {
            const w = walls[s.wallId] as Wall;
            const far = close(w.a, point) ? w.b : w.a;
            return Math.atan2(far.y - point.y, far.x - point.x);
          };
          const sorted = [...live].sort((p, q) => ang(p) - ang(q));
          for (let i = 0; i < sorted.length; i++) {
            const a = sorted[i] as WallSolid;
            const b = sorted[(i + 1) % sorted.length] as WallSolid;
            if (sorted.length < Object.keys(walls).length) return; // a degenerate neighbour broke the adjacency
            if (nearParallel(a, b)) continue;
            const shared = a.outline.filter((p) => !close(p, point) && b.outline.some((q) => close(p, q)));
            expect(shared.length).toBeGreaterThanOrEqual(1);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'short walls (shorter than neighbour thickness): finite, degenerate ones empty, the rest valid',
    () => {
      fc.assert(
        fc.property(arbitraries.nodeWalls({ short: true }), ({ walls }) => {
          const geo = computeWallGeometry(walls, {});
          checkGeometry(geo);
          const live = Object.values(geo.solids).filter((s) => !s.degenerate);
          for (const [a, b] of pairs(live)) {
            if (!nearParallel(a, b)) expect(overlapSamples(a.outline, b.outline)).toBe(0);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'collinear nodes with unequal thickness: butt caps, no overlap',
    () => {
      fc.assert(
        fc.property(arbitraries.collinearNode(), ({ walls, point }) => {
          const geo = computeWallGeometry(walls, {});
          checkGeometry(geo);
          const [a, b] = [geo.solids.n0, geo.solids.n1] as [WallSolid, WallSolid];
          expect(overlapSamples(a.outline, b.outline)).toBe(0);
          // both caps pass exactly through the node
          for (const s of [a, b]) {
            const mid = s.outline.filter((p) => Math.abs((p.x - point.x) * s.dir.x + (p.y - point.y) * s.dir.y) < 1e-6);
            expect(mid).toHaveLength(2);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );
});

describe('solids of tees (stems from 5 deg, host unchanged)', () => {
  it(
    'stem cap lies on the host face, no overlap, finite, convex',
    () => {
      fc.assert(
        fc.property(arbitraries.teeWalls(), ({ walls }) => {
          const geo = computeWallGeometry(walls, {});
          checkGeometry(geo);
          const host = geo.solids.host as WallSolid;
          const stem = geo.solids.stem as WallSolid;
          const hw = walls.host as Wall;
          expect(host.outline).toHaveLength(4);
          if (stem.degenerate) return;
          expect(overlapSamples(host.outline, stem.outline)).toBe(0);
          const dist = (p: Vec2) => Math.abs((p.x - hw.a.x) * host.leftNormal.x + (p.y - hw.a.y) * host.leftNormal.y);
          const onFace = stem.outline.filter((p) => Math.abs(dist(p) - hw.thicknessCm / 2) < 1e-6);
          expect(onFace.length).toBeGreaterThanOrEqual(2);
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );
});

describe('degenerate inputs', () => {
  it(
    'any wall set (zero-length, duplicates, overlaps, joins) with random openings: finite and convex',
    () => {
      fc.assert(
        fc.property(
          arbitraries
            .wallSet()
            .chain(({ walls }) => arbitraries.openingsFor(walls).map((openings) => ({ walls, openings }))),
          ({ walls, openings }) => {
            const geo = computeWallGeometry(walls, openings);
            checkGeometry(geo);
            for (const id of Object.keys(geo.solids)) {
              expect(clearSpanOf(walls, id)).toEqual(clearSpan(geo, id));
            }
          },
        ),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'cuts lie inside the clear span, sorted by s0',
    () => {
      fc.assert(
        fc.property(
          arbitraries
            .wallSet()
            .chain(({ walls }) => arbitraries.openingsFor(walls).map((openings) => ({ walls, openings }))),
          ({ walls, openings }) => {
            const geo = computeWallGeometry(walls, openings);
            for (const s of Object.values(geo.solids)) {
              let last = Number.NEGATIVE_INFINITY;
              for (const c of s.cuts) {
                expect(c.s0Cm).toBeGreaterThanOrEqual(s.clearStartCm - 1e-9);
                expect(c.s1Cm).toBeLessThanOrEqual(s.clearEndCm + 1e-9);
                expect(c.s0Cm).toBeGreaterThanOrEqual(last);
                last = c.s0Cm;
              }
            }
          },
        ),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'without openings pieces = [outline] for every live wall',
    () => {
      fc.assert(
        fc.property(arbitraries.wallSet(), ({ walls }) => {
          const geo = computeWallGeometry(walls, {});
          for (const s of Object.values(geo.solids)) {
            if (!s.degenerate) expect(s.pieces).toEqual([s.outline]);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'generated documents satisfy the document invariants',
    () => {
      fc.assert(
        fc.property(arbitraries.doc(), (doc) => assertDocInvariants(doc)),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'opening-free document equals a document with only suggested openings for pieces',
    () => {
      fc.assert(
        fc.property(arbitraries.doc(), (doc) => {
          const suggested: Record<Id, Opening> = {};
          for (const [id, o] of Object.entries(doc.openings)) suggested[id] = { ...o, status: 'suggested' };
          const a = computeWallGeometry(doc.walls, {});
          const b = computeWallGeometry(doc.walls, suggested);
          for (const id of Object.keys(a.solids)) expect(b.solids[id]?.pieces).toEqual(a.solids[id]?.pieces);
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );
});
