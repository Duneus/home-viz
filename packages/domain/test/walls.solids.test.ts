import { describe, expect, it } from 'vitest';
import {
  clearSpan,
  clearSpanOf,
  computeWallGeometry,
  isConvex,
  type Opening,
  signedArea,
  wallGeometryCached,
} from '../src';
import { assertDocInvariants, fixtureDoc } from '../src/testing';
import { expectPoint, hasVertex, wall, walls } from './support';

const opening = (over: Partial<Opening> & Pick<Opening, 'id' | 'wallId'>): Opening => ({
  type: 'door',
  status: 'confirmed',
  offsetCm: 100,
  widthCm: 80,
  heightCm: 205,
  sillCm: 0,
  hinge: 'start',
  swing: 'left',
  guessedType: null,
  ...over,
});

describe('free ends and basic solids', () => {
  const geo = computeWallGeometry(walls(wall('w', { x: 0, y: 0 }, { x: 400, y: 0 }, 12)), {});
  const solid = geo.solids.w;

  it('has a square outline of positive area, pieces = [outline] without openings', () => {
    expect(solid?.outline).toEqual([
      { x: 0, y: -6 },
      { x: 400, y: -6 },
      { x: 400, y: 6 },
      { x: 0, y: 6 },
    ]);
    expect(signedArea(solid?.outline ?? [])).toBeCloseTo(4800);
    expect(solid?.pieces).toEqual([solid?.outline]);
    expect(solid?.dir).toEqual({ x: 1, y: 0 });
    expect(solid?.leftNormal).toEqual({ x: 0, y: -1 });
    expect(solid?.clearStartCm).toBe(0);
    expect(solid?.clearEndCm).toBe(400);
    expect(geo.bounds).toEqual({ min: { x: 0, y: -6 }, max: { x: 400, y: 6 } });
  });

  it('emits left, right and both free caps with outward normals', () => {
    const kinds = solid?.faces.map((f) => f.kind).sort();
    expect(kinds).toEqual(['capA', 'capB', 'left', 'right']);
    const left = solid?.faces.find((f) => f.kind === 'left');
    expect(left?.normal).toEqual({ x: 0, y: -1 });
    expect(left?.p).toEqual({ x: 0, y: -6 });
    expect(left?.q).toEqual({ x: 400, y: -6 });
    expect(solid?.faces.find((f) => f.kind === 'right')?.normal).toEqual({ x: -0, y: 1 });
    expect(solid?.faces.find((f) => f.kind === 'capA')?.normal).toEqual({ x: -1, y: -0 });
    expect(solid?.faces.find((f) => f.kind === 'capB')?.normal).toEqual({ x: 1, y: 0 });
    for (const f of solid?.faces ?? []) expect([f.zMinCm, f.zMaxCm]).toEqual([0, 260]);
  });

  it('two convex blockers (left and right half) over [0, H]', () => {
    expect(solid?.blockers).toHaveLength(2);
    for (const b of solid?.blockers ?? []) {
      expect(isConvex(b.polygon)).toBe(true);
      expect(signedArea(b.polygon)).toBeCloseTo(2400);
      expect([b.zMinCm, b.zMaxCm, b.openingId]).toEqual([0, 260, null]);
    }
  });

  it('skips walls shorter than MIN_WALL_LENGTH_CM and non-finite walls', () => {
    const g = computeWallGeometry(
      walls(wall('tiny', { x: 0, y: 0 }, { x: 0.4, y: 0 }), wall('nan', { x: Number.NaN, y: 0 }, { x: 5, y: 5 })),
      {},
    );
    expect(Object.keys(g.solids)).toEqual([]);
    expect(g.bounds).toBeNull();
    expect(clearSpan(g, 'tiny')).toEqual({ startCm: 0, endCm: 0 });
  });
});

describe('L joins', () => {
  const lShape = (t1: number, t2: number) =>
    computeWallGeometry(
      walls(wall('w1', { x: 0, y: 0 }, { x: 100, y: 0 }, t1), wall('w2', { x: 0, y: 0 }, { x: 0, y: 100 }, t2)),
      {},
    );

  it('12/12: mitre through inner (6, 6) and outer (-6, -6)', () => {
    const g = lShape(12, 12);
    expect(g.solids.w1?.outline).toEqual([
      { x: -6, y: -6 },
      { x: 100, y: -6 },
      { x: 100, y: 6 },
      { x: 6, y: 6 },
    ]);
    expect(g.solids.w2?.outline).toEqual([
      { x: 6, y: 6 },
      { x: 6, y: 100 },
      { x: -6, y: 100 },
      { x: -6, y: -6 },
    ]);
    // no cap faces at a join
    expect(g.solids.w1?.faces.map((f) => f.kind).sort()).toEqual(['capB', 'left', 'right']);
  });

  it('12/25: unequal thickness gives exact mitre points', () => {
    const g = lShape(12, 25);
    const w1 = g.solids.w1?.outline ?? [];
    expectPoint(w1[0] as { x: number; y: number }, { x: -12.5, y: -6 });
    expectPoint(w1[3] as { x: number; y: number }, { x: 12.5, y: 6 });
    const w2 = g.solids.w2?.outline ?? [];
    expect(hasVertex(w2, { x: 12.5, y: 6 })).toBe(true);
    expect(hasVertex(w2, { x: -12.5, y: -6 })).toBe(true);
  });

  it('clear length uses the largest other half-thickness at each joined end', () => {
    const g = lShape(12, 25);
    expect(g.solids.w1?.clearStartCm).toBe(12.5);
    expect(g.solids.w1?.clearEndCm).toBe(100);
    expect(g.solids.w2?.clearStartCm).toBe(6);
    expect(clearSpan(g, 'w1')).toEqual({ startCm: 12.5, endCm: 100 });
  });

  it('10 degree acute join: mitre point is clamped to 3 x thickness and squared off', () => {
    const r = (10 * Math.PI) / 180;
    const g = computeWallGeometry(
      walls(
        wall('w1', { x: 0, y: 0 }, { x: 200, y: 0 }, 12),
        wall('w2', { x: 0, y: 0 }, { x: 200 * Math.cos(r), y: 200 * Math.sin(r) }, 12),
      ),
      {},
    );
    for (const id of ['w1', 'w2']) {
      const s = g.solids[id];
      expect(s?.degenerate).toBe(false);
      const nearNode = (s?.outline ?? []).filter((p) => Math.hypot(p.x, p.y) < 100);
      expect(nearNode.length).toBeGreaterThanOrEqual(2);
      for (const p of nearNode) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(36 + 1e-6);
    }
  });
});

describe('T and X joins', () => {
  it('T trims the stem to the host face and leaves the host solid unchanged', () => {
    const g = computeWallGeometry(fixtureDoc.tJunction().walls, {});
    expect(g.solids.stem?.outline).toEqual([
      { x: 206, y: 6 },
      { x: 206, y: 300 },
      { x: 194, y: 300 },
      { x: 194, y: 6 },
    ]);
    expect(g.solids.host?.outline).toEqual([
      { x: 0, y: -6 },
      { x: 400, y: -6 },
      { x: 400, y: 6 },
      { x: 0, y: 6 },
    ]);
    expect(g.solids.stem?.faces.map((f) => f.kind).sort()).toEqual(['capB', 'left', 'right']);
    expect(g.solids.stem?.clearStartCm).toBe(6);
  });

  it('T with an oblique stem: cap runs along the host face', () => {
    const g = computeWallGeometry(
      walls(wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }, 12), wall('s', { x: 200, y: 0 }, { x: 300, y: 100 }, 10)),
      {},
    );
    const outline = g.solids.s?.outline ?? [];
    const onFace = outline.filter((p) => Math.abs(p.y - 6) < 1e-9);
    expect(onFace).toHaveLength(2);
    expect(Math.abs((onFace[0]?.x ?? 0) - (onFace[1]?.x ?? 0))).toBeCloseTo(10 * Math.SQRT2, 6);
  });

  it('X node of four: each wall caps with [corner, node, corner]; walls tile the junction', () => {
    const g = computeWallGeometry(fixtureDoc.xJunction().walls, {});
    const east = g.solids.east;
    expect(east?.outline).toEqual([
      { x: 206, y: 194 },
      { x: 400, y: 194 },
      { x: 400, y: 206 },
      { x: 206, y: 206 },
      { x: 200, y: 200 },
    ]);
    expect(isConvex(east?.outline ?? [])).toBe(true);
    let total = 0;
    for (const s of Object.values(g.solids)) total += signedArea(s.outline);
    // four arms of 200 x 12 minus 4 corner triangles (6 x 6 / 2) plus nothing: junction square 144 is covered exactly once
    expect(total).toBeCloseTo(4 * 200 * 12 - 144 + 4 * 0, 6);
  });

  it('X with unequal thickness: clear length uses the largest half-thickness of the others', () => {
    const doc = fixtureDoc.xJunction();
    (doc.walls.south as { thicknessCm: number }).thicknessCm = 30;
    const g = computeWallGeometry(doc.walls, {});
    expect(g.solids.east?.clearStartCm).toBe(15);
    expect(g.solids.south?.clearStartCm).toBe(6);
  });

  it('collinear node: square butt caps through the node, even with unequal thickness', () => {
    const g = computeWallGeometry(
      walls(wall('l', { x: 0, y: 0 }, { x: 100, y: 0 }, 12), wall('r', { x: 100, y: 0 }, { x: 200, y: 0 }, 24)),
      {},
    );
    expect(g.solids.l?.outline).toEqual([
      { x: 0, y: -6 },
      { x: 100, y: -6 },
      { x: 100, y: 6 },
      { x: 0, y: 6 },
    ]);
    expect(g.solids.r?.outline[0]).toEqual({ x: 100, y: -12 });
    expect(g.solids.l?.clearEndCm).toBe(88);
  });

  it('a wall whose caps consume its band is degenerate, finite and empty', () => {
    const g = computeWallGeometry(
      walls(wall('long', { x: 0, y: 0 }, { x: 200, y: 0 }, 12), wall('stub', { x: 0, y: 0 }, { x: 0, y: 5 }, 40)),
      {},
    );
    const stub = g.solids.stub;
    expect(stub?.degenerate).toBe(true);
    expect([stub?.pieces, stub?.faces, stub?.blockers]).toEqual([[], [], []]);
    expect(stub?.clearLengthCm).toBeGreaterThanOrEqual(0);
    expect(g.solids.long?.degenerate).toBe(false);
  });
});

describe('openings', () => {
  const base = wall('w', { x: 0, y: 0 }, { x: 400, y: 0 }, 12);

  it('window: three spans of faces per side with z ranges; hole in the pieces; sill and lintel blockers', () => {
    const win = opening({
      id: 'win',
      wallId: 'w',
      type: 'window',
      offsetCm: 200,
      widthCm: 100,
      heightCm: 120,
      sillCm: 90,
    });
    const s = computeWallGeometry(walls(base), { win }).solids.w;
    const left = s?.faces.filter((f) => f.kind === 'left') ?? [];
    expect(left.map((f) => [f.p.x, f.q.x, f.zMinCm, f.zMaxCm, f.openingId])).toEqual([
      [0, 150, 0, 260, null],
      [150, 250, 0, 90, 'win'],
      [150, 250, 210, 260, 'win'],
      [250, 400, 0, 260, null],
    ]);
    expect(s?.pieces).toHaveLength(2);
    expect(s?.cuts[0]).toMatchObject({
      s0Cm: 150,
      s1Cm: 250,
      sillCm: 90,
      topCm: 210,
      status: 'confirmed',
      type: 'window',
    });
    expect(s?.cuts[0]?.quad).toEqual([
      { x: 150, y: -6 },
      { x: 250, y: -6 },
      { x: 250, y: 6 },
      { x: 150, y: 6 },
    ]);
    const prisms = s?.blockers.filter((b) => b.openingId === 'win').map((b) => [b.zMinCm, b.zMaxCm]);
    expect(prisms).toEqual([
      [0, 90],
      [210, 260],
    ]);
    // the two solid sides contribute 2 halves each
    expect(s?.blockers.filter((b) => b.openingId === null)).toHaveLength(4);
  });

  it('door: only the lintel remains above; no sill prism', () => {
    const door = opening({ id: 'd', wallId: 'w', offsetCm: 100, widthCm: 90 });
    const s = computeWallGeometry(walls(base), { d: door }).solids.w;
    const left = s?.faces.filter((f) => f.kind === 'left') ?? [];
    expect(left.map((f) => [f.p.x, f.q.x, f.zMinCm, f.zMaxCm, f.openingId])).toEqual([
      [0, 55, 0, 260, null],
      [55, 145, 205, 260, 'd'],
      [145, 400, 0, 260, null],
    ]);
    expect(s?.blockers.filter((b) => b.openingId === 'd').map((b) => [b.zMinCm, b.zMaxCm])).toEqual([[205, 260]]);
  });

  it('a door as tall as the wall leaves no lintel and no face above the cut', () => {
    const door = opening({ id: 'd', wallId: 'w', heightCm: 300 });
    const s = computeWallGeometry(walls(base), { d: door }).solids.w;
    expect(s?.cuts[0]?.topCm).toBe(260);
    expect(s?.faces.filter((f) => f.openingId === 'd')).toEqual([]);
    expect(s?.blockers.filter((b) => b.openingId === 'd')).toEqual([]);
  });

  it('suggested openings are listed as cuts but remove nothing', () => {
    const sug = opening({ id: 's', wallId: 'w', status: 'suggested' });
    const s = computeWallGeometry(walls(base), { s: sug }).solids.w;
    expect(s?.cuts.map((c) => c.status)).toEqual(['suggested']);
    expect(s?.pieces).toHaveLength(1);
    expect(s?.faces.filter((f) => f.kind === 'left')).toHaveLength(1);
    expect(s?.blockers).toHaveLength(2);
  });

  it('clamps cuts defensively into the clear span and sorts them by s0', () => {
    const w = walls(base, wall('n', { x: 400, y: 0 }, { x: 400, y: 300 }, 40));
    const a = opening({ id: 'a', wallId: 'w', offsetCm: 380, widthCm: 100 });
    const b = opening({ id: 'b', wallId: 'w', offsetCm: 50, widthCm: 80 });
    const s = computeWallGeometry(w, { a, b }).solids.w;
    expect(s?.cuts.map((c) => c.openingId)).toEqual(['b', 'a']);
    expect(s?.cuts[1]?.s0Cm).toBe(330);
    expect(s?.cuts[1]?.s1Cm).toBe(380); // clear end = 400 - 20
  });

  it('ignores openings on unknown walls and non-positive widths', () => {
    const g = computeWallGeometry(walls(base), {
      x: opening({ id: 'x', wallId: 'nope' }),
      z: opening({ id: 'z', wallId: 'w', widthCm: 0 }),
    });
    expect(g.solids.w?.cuts).toEqual([]);
  });
});

describe('fixtures and cache', () => {
  it('all structure fixtures satisfy the document invariants', () => {
    const makers = [
      fixtureDoc.empty,
      fixtureDoc.lRoom,
      fixtureDoc.tJunction,
      fixtureDoc.xJunction,
      fixtureDoc.apartment,
      fixtureDoc.withSuggestedOpenings,
    ];
    for (const make of makers) {
      assertDocInvariants(make());
    }
  });

  it('apartment: 19 walls, 4 doors, 3 windows, every opening inside its clear span, nothing degenerate', () => {
    const doc = fixtureDoc.apartment();
    expect(Object.keys(doc.walls)).toHaveLength(19);
    const kinds = Object.values(doc.openings).map((o) => o.type);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'window')).toHaveLength(3);
    const g = computeWallGeometry(doc.walls, doc.openings);
    for (const s of Object.values(g.solids)) expect(s.degenerate).toBe(false);
    for (const o of Object.values(doc.openings)) {
      const span = clearSpanOf(doc.walls, o.wallId);
      expect(o.offsetCm - o.widthCm / 2).toBeGreaterThanOrEqual(span.startCm);
      expect(o.offsetCm + o.widthCm / 2).toBeLessThanOrEqual(span.endCm);
    }
    expect(Object.values(g.solids).reduce((n, s) => n + s.cuts.length, 0)).toBe(7);
  });

  it('wallGeometryCached keys on (walls, openings) identity', () => {
    const doc = fixtureDoc.apartment();
    const first = wallGeometryCached(doc.walls, doc.openings);
    expect(wallGeometryCached(doc.walls, doc.openings)).toBe(first);
    expect(wallGeometryCached(doc.walls, { ...doc.openings })).not.toBe(first);
    expect(wallGeometryCached({ ...doc.walls }, doc.openings)).not.toBe(first);
    expect(first).toEqual(computeWallGeometry(doc.walls, doc.openings));
  });
});
