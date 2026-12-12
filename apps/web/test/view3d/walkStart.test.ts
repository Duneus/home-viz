import { type BlockingSegment, closestPointOnSegment, walkBlockingSegments, wallGeometryCached } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { describe, expect, it } from 'vitest';
import { chooseWalkStart, WALK_RADIUS_CM, yawOfPlanDirection } from '../../src/view3d/controls/walkStart';

const clearance = (segs: readonly BlockingSegment[], x: number, y: number): number =>
  Math.min(
    ...segs.map((s) => {
      const c = closestPointOnSegment(s, { x, y });
      return Math.hypot(x - c.x, y - c.y);
    }),
  );

const apartment = () => {
  const doc = fixtureDoc.apartment();
  const geo = wallGeometryCached(doc.walls, doc.openings);
  return { geo, segs: walkBlockingSegments(geo) };
};

describe('chooseWalkStart', () => {
  it('yaw 0 looks along -z; the plan direction (dx, dy) maps to atan2(-dx, -dy)', () => {
    expect(yawOfPlanDirection(0, -1)).toBeCloseTo(0, 9);
    expect(yawOfPlanDirection(-1, 0)).toBeCloseTo(Math.PI / 2, 9); // looking toward -x is a left turn
    expect(Math.abs(yawOfPlanDirection(0, 1))).toBeCloseTo(Math.PI, 9);
  });

  it('keeps the point the orbit camera looks at when it is a free spot inside a room, and looks the same way', () => {
    const { geo, segs } = apartment();
    const orbit = { position: [8, 6, 9] as const, target: [1.5, 0, 1.5] as const }; // the living room
    const start = chooseWalkStart(segs, geo.bounds, orbit);
    expect([start.x, start.y]).toEqual([150, 150]);
    expect(start.yawRad).toBeCloseTo(yawOfPlanDirection(1.5 - 8, 1.5 - 9), 9);
  });

  it('moves a target that lies inside a wall or outside the building to the nearest free spot inside', () => {
    const { geo, segs } = apartment();
    const targets: [number, number][] = [
      [3.0, 1.0], // inside the wall v1 (x = 300)
      [-5, -5], // far outside
      [12, 3], // east of the building
    ];
    for (const [tx, tz] of targets) {
      const start = chooseWalkStart(segs, geo.bounds, { position: [tx + 5, 6, tz + 5], target: [tx, 0, tz] });
      expect(clearance(segs, start.x, start.y)).toBeGreaterThanOrEqual(WALK_RADIUS_CM + 10);
      expect(start.x).toBeGreaterThan(0);
      expect(start.x).toBeLessThan(900);
      expect(start.y).toBeGreaterThan(0);
      expect(start.y).toBeLessThan(600);
    }
  });

  it('without an orbit camera starts near the middle of the plan, away from walls, facing the longest view', () => {
    const { geo, segs } = apartment();
    const start = chooseWalkStart(segs, geo.bounds, null);
    expect(clearance(segs, start.x, start.y)).toBeGreaterThanOrEqual(WALK_RADIUS_CM + 10);
    expect(Math.hypot(start.x - 450, start.y - 300)).toBeLessThan(250);
    expect(Number.isFinite(start.yawRad)).toBe(true);
  });

  it('with no walls it uses the orbit target, or the middle of the bounds, or a default', () => {
    expect(chooseWalkStart([], null, null)).toMatchObject({ x: 300, y: 200 });
    expect(chooseWalkStart([], { min: { x: 0, y: 0 }, max: { x: 200, y: 100 } }, null)).toMatchObject({
      x: 100,
      y: 50,
    });
    expect(chooseWalkStart([], null, { position: [0, 5, 5], target: [2, 0, 1] })).toMatchObject({ x: 200, y: 100 });
  });

  it('is fast on the 150-wall N-01 plan', () => {
    const doc = fixtureDoc.n01();
    const geo = wallGeometryCached(doc.walls, doc.openings);
    const segs = walkBlockingSegments(geo);
    const t0 = performance.now();
    const start = chooseWalkStart(segs, geo.bounds, { position: [30, 20, 30], target: [18, 0, 16] });
    expect(performance.now() - t0).toBeLessThan(500);
    expect(clearance(segs, start.x, start.y)).toBeGreaterThanOrEqual(WALK_RADIUS_CM);
  });
});
