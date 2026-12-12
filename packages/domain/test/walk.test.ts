import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type BlockingSegment,
  computeWallGeometry,
  distanceToSegment,
  type Id,
  type Opening,
  type Vec2,
  type Wall,
  walkBlockingSegments,
  walkStep,
} from '../src';
import { fixtureDoc } from '../src/testing';
import { FC_RUNS } from './support';

const R = 25;

const wallOf = (id: Id, a: Vec2, b: Vec2, t = 12): Wall => ({
  id,
  a,
  b,
  thicknessCm: t,
  heightCm: 260,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
});
/** `centreX` is the world x of the opening centre (the wall starts at x = -1000). */
const opening = (
  id: Id,
  type: Opening['type'],
  centreX: number,
  widthCm: number,
  status: Opening['status'] = 'confirmed',
): Opening => ({
  id,
  wallId: 'w',
  type,
  status,
  offsetCm: centreX + 1000,
  widthCm,
  heightCm: type === 'window' ? 120 : 205,
  sillCm: type === 'window' ? 90 : 0,
  hinge: 'start',
  swing: 'left',
  guessedType: null,
});
/** A long horizontal wall (y = 0, x from -1000 to 1000; faces at y = +-6) with the given openings. */
function segsFor(...openings: Opening[]): BlockingSegment[] {
  const geo = computeWallGeometry(
    { w: wallOf('w', { x: -1000, y: 0 }, { x: 1000, y: 0 }) },
    Object.fromEntries(openings.map((o) => [o.id, o])),
  );
  return walkBlockingSegments(geo);
}

/** Walks in small steps like a frame loop. */
function walk(start: Vec2, to: Vec2, segs: readonly BlockingSegment[], step = 4): Vec2 {
  let p = start;
  const total = Math.hypot(to.x - start.x, to.y - start.y);
  const n = Math.max(1, Math.ceil(total / step));
  for (let i = 0; i < n; i++) p = walkStep(p, { x: (to.x - start.x) / n, y: (to.y - start.y) / n }, R, segs);
  return p;
}

describe('walkStep', () => {
  const solid = segsFor();

  it('moves freely in the open', () => {
    expect(walkStep({ x: 0, y: 200 }, { x: 3, y: 4 }, R, solid)).toEqual({ x: 3, y: 204 });
  });

  it('stops at radius from a wall face', () => {
    const p = walk({ x: 0, y: 200 }, { x: 0, y: -100 }, solid);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(6 + R, 6);
  });

  it('slides along the wall: the tangential component is kept', () => {
    const p = walkStep({ x: 0, y: 6 + R }, { x: 30, y: -30 }, R, solid);
    expect(p.x).toBeCloseTo(30, 6);
    expect(p.y).toBeCloseTo(6 + R, 6);
    const q = walk({ x: -100, y: 100 }, { x: 100, y: -20 }, solid); // diagonal into the wall
    expect(q.x).toBeCloseTo(100, 4);
    expect(q.y).toBeCloseTo(6 + R, 4);
  });

  it('does not tunnel through a wall on a very long step', () => {
    const p = walkStep({ x: 0, y: 200 }, { x: 0, y: -400 }, R, solid);
    expect(p.y).toBeGreaterThanOrEqual(6 + R - 1e-6);
  });

  it('is pushed out of a wall it starts inside, away from where it came from', () => {
    const p = walkStep({ x: 0, y: 0 }, { x: 0, y: 0 }, R, solid);
    expect(Math.abs(p.y)).toBeCloseTo(6 + R, 6);
  });

  it('turns a convex corner without entering it', () => {
    const geo = computeWallGeometry({ w: wallOf('w', { x: 0, y: 0 }, { x: 200, y: 0 }) }, {});
    const segs = walkBlockingSegments(geo);
    const p = walk({ x: 230, y: 40 }, { x: 150, y: -40 }, segs, 2);
    for (const s of segs) expect(distanceToSegment(s, p)).toBeGreaterThanOrEqual(R - 1e-6);
  });

  it('passes through a door and a passage', () => {
    for (const type of ['door', 'passage'] as const) {
      const segs = segsFor(opening('o', type, 0, 90));
      const p = walk({ x: 0, y: 150 }, { x: 0, y: -150 }, segs);
      expect(p.x).toBeCloseTo(0, 6);
      expect(p.y).toBeCloseTo(-150, 6);
    }
  });

  it('is blocked by a window (the sill face blocks)', () => {
    const segs = segsFor(opening('o', 'window', 0, 120));
    const p = walk({ x: 0, y: 150 }, { x: 0, y: -150 }, segs);
    expect(p.y).toBeCloseTo(6 + R, 6);
  });

  it('is blocked by the wall beside a door, and by the jamb from inside the doorway', () => {
    const segs = segsFor(opening('o', 'door', 0, 90));
    const beside = walk({ x: 100, y: 150 }, { x: 100, y: -150 }, segs);
    expect(beside.y).toBeCloseTo(6 + R, 6);
    const inDoorway = walk({ x: 0, y: 0 }, { x: 200, y: 0 }, segs);
    expect(inDoorway.x).toBeLessThanOrEqual(45 - R + 1e-6); // jamb at x = 45
  });

  it('a suggested opening is still a solid wall', () => {
    const segs = segsFor(opening('o', 'door', 0, 90, 'suggested'));
    expect(walk({ x: 0, y: 150 }, { x: 0, y: -150 }, segs).y).toBeCloseTo(6 + R, 6);
  });

  it('works in the fixture apartment: from the hall through door-hall, but not through a window', () => {
    const apt = fixtureDoc.apartment();
    const segs = walkBlockingSegments(computeWallGeometry(apt.walls, apt.openings));
    // h1 (y 250), door-hall x 105..195: walk north from the south room to the north room
    const through = walk({ x: 150, y: 330 }, { x: 150, y: 150 }, segs);
    expect(through.y).toBeCloseTo(150, 6);
    // win-1 in 'top' (y 0, x 90..210)
    const blocked = walk({ x: 150, y: 100 }, { x: 150, y: -100 }, segs);
    expect(blocked.y).toBeGreaterThanOrEqual(10 + R - 1e-6);
  });

  it('property: random walks in a closed room never end closer than the radius to a wall', () => {
    const room = fixtureDoc.lRoom();
    const segs = walkBlockingSegments(computeWallGeometry(room.walls, room.openings));
    fc.assert(
      fc.property(
        fc.record({
          x: fc.double({ min: 40, max: 360, noNaN: true }),
          y: fc.double({ min: 40, max: 260, noNaN: true }),
        }),
        fc.array(
          fc.record({
            x: fc.double({ min: -60, max: 60, noNaN: true }),
            y: fc.double({ min: -60, max: 60, noNaN: true }),
          }),
          { maxLength: 30 },
        ),
        (start, deltas) => {
          let p: Vec2 = start;
          for (const d of deltas) {
            p = walkStep(p, d, R, segs);
            for (const s of segs) expect(distanceToSegment(s, p)).toBeGreaterThanOrEqual(R - 1e-6);
            expect(p.x).toBeGreaterThan(0);
            expect(p.x).toBeLessThan(400);
            expect(p.y).toBeGreaterThan(0);
            expect(p.y).toBeLessThan(300);
          }
        },
      ),
      { numRuns: FC_RUNS },
    );
  });
});

describe('walkBlockingSegments', () => {
  it('has no segment along a confirmed door but keeps window faces', () => {
    const door = segsFor(opening('d', 'door', 0, 90));
    const window = segsFor(opening('o', 'window', 0, 120));
    const solidCount = segsFor().length;
    const along = (segs: BlockingSegment[], x: number) =>
      segs.filter(
        (s) =>
          Math.abs(s.p.y) === 6 && Math.abs(s.q.y) === 6 && Math.min(s.p.x, s.q.x) < x && Math.max(s.p.x, s.q.x) > x,
      );
    expect(along(solid(), 0)).toHaveLength(2);
    expect(along(door, 0)).toHaveLength(0);
    expect(along(window, 0).length).toBeGreaterThan(0);
    expect(door.length).toBeGreaterThan(solidCount - 2);

    function solid(): BlockingSegment[] {
      return segsFor();
    }
  });
});
