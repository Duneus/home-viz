import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildCollisionWorld,
  checkPlacements,
  computeLayoutWarnings,
  computeWallGeometry,
  doorSwing,
  type Id,
  type Placement,
  type ProjectDoc,
  type Warning,
  warningsByPlacement,
} from '../src';
import { fixtureDoc } from '../src/testing';
import { item } from './arrange.support';
import { FC_RUNS, PROP_TIMEOUT_MS } from './support';

declare const performance: { now(): number };

const room = fixtureDoc.lRoom();
const roomGeo = computeWallGeometry(room.walls, room.openings);

function check(placements: Placement[], subjects = placements, geometry = roomGeo, doors = [] as never[]): Warning[] {
  return checkPlacements(buildCollisionWorld({ geometry, doors, placements }), subjects);
}

describe('item-item collisions (R-46)', () => {
  it('flush contact and overlap up to 0.5 cm are not collisions; 0.6 cm is', () => {
    const a = item('a', 100, 100, 100, 100);
    expect(check([a, item('b', 200, 100, 100, 100)])).toEqual([]); // flush
    expect(check([a, item('b', 199.6, 100, 100, 100)])).toEqual([]); // 0.4 cm
    const hit = check([a, item('b', 199.4, 100, 100, 100)]); // 0.6 cm
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ kind: 'item-item', placementId: 'a', otherId: 'b' });
    expect(hit[0]?.depthCm).toBeCloseTo(0.6, 9);
  });

  it('rotated footprints use SAT, not bounding boxes', () => {
    const a = item('a', 100, 100, 100, 100);
    // a 45 degree square next to a: AABBs overlap, shapes do not
    const diamond = item('b', 100 + 50 + 20, 100 + 50 + 20, 40, 40, { rotationDeg: 45 });
    expect(check([a, diamond])).toEqual([]);
    expect(check([a, { ...diamond, xCm: 100 + 50 + 5, yCm: 100 + 50 + 5 }])).toHaveLength(1);
  });

  it('requires a vertical overlap above 0.5 cm and ignores items with collides = false', () => {
    const a = item('a', 100, 100, 100, 100, { heightCm: 50 });
    expect(check([a, item('b', 100, 100, 100, 100, { elevationCm: 50 })])).toEqual([]); // stacked, touching
    expect(check([a, item('b', 100, 100, 100, 100, { elevationCm: 49.7 })])).toEqual([]); // 0.3 cm
    expect(check([a, item('b', 100, 100, 100, 100, { elevationCm: 40 })])).toHaveLength(1);
    expect(check([a, item('b', 100, 100, 100, 100, { collides: false })])).toEqual([]);
    expect(check([item('b', 100, 100, 100, 100, { collides: false })])).toEqual([]);
  });

  it('subjects are tested at their own pose, ignoring stale world entries; a subject pair is reported once', () => {
    const stale = item('a', 100, 100, 100, 100);
    const other = item('b', 600, 100, 100, 100);
    const world = buildCollisionWorld({ geometry: roomGeo, doors: [], placements: [stale, other] });
    expect(checkPlacements(world, [{ ...stale, xCm: 560 }])).toMatchObject([{ placementId: 'a', otherId: 'b' }]);
    expect(checkPlacements(world, [stale])).toEqual([]);
    const pair = checkPlacements(buildCollisionWorld({ geometry: roomGeo, doors: [], placements: [] }), [
      item('z', 100, 100, 100, 100),
      item('c', 120, 100, 100, 100),
    ]);
    expect(pair).toHaveLength(1);
    expect(pair[0]).toMatchObject({ placementId: 'c', otherId: 'z' });
  });
});

describe('item-wall collisions (R-47)', () => {
  const sofa = (y: number, init = {}) => item('s', 200, y, 200, 90, init);

  it('flush against the wall face is no collision; 0.6 cm into the wall is', () => {
    expect(check([sofa(6 + 45)])).toEqual([]);
    expect(check([sofa(6 + 45 - 0.4)])).toEqual([]);
    const hit = check([sofa(6 + 45 - 0.6)]);
    expect(hit).toMatchObject([{ kind: 'item-wall', placementId: 's', otherId: 'w1' }]);
    expect(hit[0]?.depthCm).toBeCloseTo(0.6, 9);
  });

  it('reports the deepest penetration once per wall (per blocker, so at most half the thickness)', () => {
    const hit = check([sofa(6 + 45 - 4)]);
    expect(hit).toHaveLength(1);
    expect(hit[0]?.depthCm).toBeCloseTo(4, 9);
    expect(check([sofa(6 + 45 - 9)])[0]?.depthCm).toBeCloseTo(6, 9);
    const corner = check([item('c', 20, 20, 60, 60)]);
    expect(corner.map((w) => w.otherId).sort()).toEqual(['w1', 'w4']);
  });

  it('a window frees only the region above its sill', () => {
    const doc = fixtureDoc.apartment();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    // win-1 in 'top' (y 0, t 20): x 90..210, sill 90, top 210. Intrude 5 cm into the wall band at y in [5, 10].
    const intruder = (elevationCm: number, heightCm: number) =>
      item('i', 150, 10 + 20 - 5, 60, 40, { elevationCm, heightCm }); // spans y 5..45
    const hits = (p: Placement) => check([p], [p], geo).filter((w) => w.kind === 'item-wall');
    expect(hits(intruder(100, 50))).toEqual([]); // between sill and lintel: inside the opening
    expect(hits(intruder(0, 50))).toHaveLength(1); // below the sill
    expect(hits(intruder(215, 40))).toHaveLength(1); // above the lintel
    expect(hits(intruder(90, 120))).toEqual([]); // exactly the glazed band
  });

  it('a door opening is free at floor level', () => {
    const doc = fixtureDoc.apartment();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    // door-hall in h1 (y 250, t 10): x 105..195; an item standing in the doorway
    const p = item('i', 150, 250, 40, 40);
    expect(check([p], [p], geo).filter((w) => w.kind === 'item-wall')).toEqual([]);
  });
});

describe('door-swing clearance (R-48)', () => {
  const doc = fixtureDoc.apartment();
  const geo = computeWallGeometry(doc.walls, doc.openings);
  const opening = doc.openings['door-hall'];
  const wall = doc.walls.h1;
  if (!opening || !wall) throw new Error('fixture changed');
  const swing = doorSwing(geo, wall, opening); // hinge (105, 245), disc towards -y, radius 90
  const withDoors = (p: Placement) =>
    checkPlacements(buildCollisionWorld({ geometry: geo, doors: [swing], placements: [p] }), [p]);

  it('an item inside the swing sector blocks the door; one outside does not', () => {
    expect(withDoors(item('i', 150, 200, 60, 60))).toMatchObject([
      { kind: 'blocks-door', placementId: 'i', otherId: 'door-hall' },
    ]);
    expect(withDoors(item('i', 250, 200, 60, 60))).toEqual([]);
  });

  it('only items below 200 cm elevation block, and only colliding ones', () => {
    expect(withDoors(item('i', 150, 200, 60, 60, { elevationCm: 199 }))).toHaveLength(1);
    expect(withDoors(item('i', 150, 200, 60, 60, { elevationCm: 200 }))).toEqual([]);
    expect(withDoors(item('i', 150, 200, 60, 60, { collides: false }))).toEqual([]);
  });

  it('computeLayoutWarnings uses confirmed doors only', () => {
    const d: ProjectDoc = structuredClone(doc);
    d.placements.i = item('i', 150, 200, 60, 60);
    const full = computeLayoutWarnings(d, 'layout-1', geo);
    expect(full.some((w) => w.kind === 'blocks-door' && w.otherId === 'door-hall')).toBe(true);
    const suggested = structuredClone(d);
    const o = suggested.openings['door-hall'];
    if (o) o.status = 'suggested';
    const g2 = computeWallGeometry(suggested.walls, suggested.openings);
    expect(computeLayoutWarnings(suggested, 'layout-1', g2).some((w) => w.kind === 'blocks-door')).toBe(false);
    expect(computeLayoutWarnings(d, 'other-layout', geo)).toEqual([]);
  });
});

describe('warningsByPlacement', () => {
  it('lists item-item on both items (mirrored) and the rest on one', () => {
    const ws: Warning[] = [
      { kind: 'item-item', placementId: 'a', otherId: 'b', depthCm: 2 },
      { kind: 'item-wall', placementId: 'a', otherId: 'w1', depthCm: 1 },
      { kind: 'blocks-door', placementId: 'c', otherId: 'o1', depthCm: 3 },
    ];
    const m = warningsByPlacement(ws);
    expect(m.get('a')).toEqual([ws[0], ws[1]]);
    expect(m.get('b')).toEqual([{ kind: 'item-item', placementId: 'b', otherId: 'a', depthCm: 2 }]);
    expect(m.get('c')).toEqual([ws[2]]);
    expect(m.size).toBe(3);
  });
});

describe('collision properties', () => {
  const placementArb = (id: Id, sortIndex: number) =>
    fc
      .record({
        x: fc.integer({ min: 20, max: 380 }),
        y: fc.integer({ min: 20, max: 280 }),
        w: fc.integer({ min: 20, max: 120 }),
        d: fc.integer({ min: 20, max: 120 }),
        rot: fc.integer({ min: 0, max: 359 }),
        elev: fc.constantFrom(0, 0, 0, 40, 100),
        h: fc.constantFrom(30, 80),
        collides: fc.boolean(),
      })
      .map((r) =>
        item(id, r.x, r.y, r.w, r.d, {
          rotationDeg: r.rot,
          elevationCm: r.elev,
          heightCm: r.h,
          collides: r.collides,
          sortIndex,
        }),
      );
  const setArb = fc
    .integer({ min: 2, max: 12 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => placementArb(`p${String(i).padStart(2, '0')}`, i))));
  const key = (w: Warning) =>
    w.kind === 'item-item'
      ? `${w.kind}|${[w.placementId, w.otherId].sort().join('|')}`
      : `${w.kind}|${w.placementId}|${w.otherId}`;

  it(
    'depth is symmetric, and far-apart items never collide',
    () => {
      fc.assert(
        fc.property(placementArb('a', 0), placementArb('b', 1), (a, b) => {
          const ab = check([a, b], [a], { ...roomGeo, blockers: [] }).filter((w) => w.kind === 'item-item');
          const ba = check([a, b], [b], { ...roomGeo, blockers: [] }).filter((w) => w.kind === 'item-item');
          expect(ab.length).toBe(ba.length);
          if (ab[0] && ba[0]) expect(ab[0].depthCm).toBeCloseTo(ba[0].depthCm, 9);
          const reach = Math.hypot(a.widthCm, a.depthCm) / 2 + Math.hypot(b.widthCm, b.depthCm) / 2;
          if (Math.hypot(a.xCm - b.xCm, a.yCm - b.yCm) > reach) expect(ab).toEqual([]);
        }),
        { numRuns: FC_RUNS },
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'checkPlacements equals the full pass restricted to the subjects',
    () => {
      fc.assert(
        fc.property(setArb, fc.array(fc.boolean(), { minLength: 12, maxLength: 12 }), (placements, mask) => {
          const subjects = placements.filter((_, i) => mask[i]);
          const world = buildCollisionWorld({ geometry: roomGeo, doors: [], placements });
          const full = checkPlacements(world, placements);
          const ids = new Set(subjects.map((s) => s.id));
          const expected = full
            .filter((w) => ids.has(w.placementId) || (w.kind === 'item-item' && ids.has(w.otherId)))
            .map(key)
            .sort();
          const got = checkPlacements(world, subjects).map(key).sort();
          expect(got).toEqual(expected);
        }),
        { numRuns: FC_RUNS },
      );
    },
    PROP_TIMEOUT_MS,
  );
});

describe('collision budget (A§11.2 WP-07 DoD, R-50)', () => {
  it('1 subject at 200 items on the 150-wall fixture: median over 20 runs is under 1 ms (asserted < 4 ms)', () => {
    const doc = fixtureDoc.n01();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    const placements = Object.values(doc.placements);
    expect(placements).toHaveLength(200);
    const subject = placements[0] as Placement;
    const world = buildCollisionWorld({ geometry: geo, doors: [], placements, exclude: new Set([subject.id]) });
    for (let i = 0; i < 10; i++) checkPlacements(world, [subject]); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const moved = { ...subject, xCm: subject.xCm + i * 3, yCm: subject.yCm + i * 2 };
      const t0 = performance.now();
      checkPlacements(world, [moved]);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = ((times[9] as number) + (times[10] as number)) / 2;
    expect(median).toBeLessThan(4);
  });

  it('20 subjects at 200 items stay under 4 ms too', () => {
    const doc = fixtureDoc.n01();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    const placements = Object.values(doc.placements);
    const subjects = placements.slice(0, 20);
    const world = buildCollisionWorld({
      geometry: geo,
      doors: [],
      placements,
      exclude: new Set(subjects.map((s) => s.id)),
    });
    for (let i = 0; i < 10; i++) checkPlacements(world, subjects);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      checkPlacements(world, subjects);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(((times[9] as number) + (times[10] as number)) / 2).toBeLessThan(4);
  });
});
