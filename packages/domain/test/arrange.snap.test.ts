import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeWallGeometry,
  type FaceSegment,
  type ItemBox,
  type ItemSnapInput,
  itemEdgeFrame,
  measureClearances,
  type Pose,
  snapItem,
  snapMeasurePoint,
  snapToleranceCm,
} from '../src';
import { fixtureDoc } from '../src/testing';
import { item } from './arrange.support';
import { FC_RUNS } from './support';

// L room: walls centred on 0..400 x 0..300, t = 12, so the interior faces are x = 6/394, y = 6/294.
const room = fixtureDoc.lRoom();
const roomGeo = computeWallGeometry(room.walls, room.openings);

const SOFA: ItemBox = { widthCm: 200, depthCm: 90, heightCm: 80, elevationCm: 0 };
const pose = (xCm: number, yCm: number, rotationDeg = 0): Pose => ({ xCm, yCm, rotationDeg });
const input = (p: Pose, extra: Partial<ItemSnapInput> = {}, box: ItemBox = SOFA): ItemSnapInput => ({
  box,
  pose: p,
  faces: roomGeo.faces,
  others: [],
  toleranceCm: 10,
  gridCm: null,
  enabled: true,
  ...extra,
});

describe('snapToleranceCm (R-42)', () => {
  it('converts 10 px to cm and clamps to [2, 30]', () => {
    expect(snapToleranceCm(10, 0.5)).toBe(5);
    expect(snapToleranceCm(10, 0.01)).toBe(2);
    expect(snapToleranceCm(10, 100)).toBe(30);
    expect(snapToleranceCm(10, Number.NaN)).toBe(2);
  });
});

describe('snapItem (R-42)', () => {
  it('a sofa 3 cm from a wall becomes flush and parallel', () => {
    const r = snapItem(input(pose(200, 6 + 45 + 3, 4)));
    expect(r.pose.xCm).toBeCloseTo(200, 9);
    expect(r.pose.yCm).toBeCloseTo(51, 9);
    expect(r.pose.rotationDeg).toBeCloseTo(0, 9);
    expect(r.snapped).toHaveLength(1);
    expect(r.snapped[0]?.edge).toBe('back');
    expect(r.snapped[0]?.target.kind).toBe('wall');
  });

  it('rotates exactly parallel from either side and from 359 degrees', () => {
    for (const rot of [-9, 9, 351, 0.5]) {
      const r = snapItem(input(pose(200, 55, ((rot % 360) + 360) % 360)));
      expect(Math.min(r.pose.rotationDeg, 360 - r.pose.rotationDeg)).toBeCloseTo(0, 9);
    }
  });

  it('does not snap beyond 10 degrees of parallel or beyond the tolerance', () => {
    expect(snapItem(input(pose(200, 55, 12))).snapped).toEqual([]);
    const far = snapItem(input(pose(200, 6 + 45 + 11)));
    expect(far.snapped).toEqual([]);
    expect(far.pose).toEqual(pose(200, 62));
  });

  it('a corner snaps both axes', () => {
    const r = snapItem(input(pose(6 + 100 + 4, 6 + 45 + 4)));
    expect(r.pose.xCm).toBeCloseTo(106, 9);
    expect(r.pose.yCm).toBeCloseTo(51, 9);
    expect(r.snapped.map((s) => s.edge).sort()).toEqual(['back', 'left']);
  });

  it('an item penetrating a wall by up to the tolerance is pulled out flush', () => {
    const r = snapItem(input(pose(200, 6 + 45 - 3)));
    expect(r.pose.yCm).toBeCloseTo(51, 9);
    const deep = snapItem(input(pose(200, 6 + 45 - 11)));
    expect(deep.snapped).toEqual([]);
  });

  it('rotated item (90 degrees) snaps its own edge: the front faces the wall', () => {
    // rotation 90: local front (0,1) -> (-1,0), facing left; the front edge is at x - D/2
    const r = snapItem(input(pose(6 + 45 + 2, 150, 90)));
    expect(r.pose.xCm).toBeCloseTo(51, 9);
    expect(r.snapped[0]?.edge).toBe('front');
  });

  it('Alt (enabled = false) disables every snap including the grid', () => {
    const p = pose(203.3, 56.1, 3);
    expect(snapItem(input(p, { enabled: false, gridCm: 5 }))).toEqual({ pose: p, snapped: [], grid: false });
  });

  it('ignores walls it does not run alongside (lateral overlap) and faces outside its z-range', () => {
    // 2 cm from the end of an isolated wall that lies beside the item's path
    const lone = computeWallGeometry(
      {
        w: {
          id: 'w',
          a: { x: 0, y: 0 },
          b: { x: 100, y: 0 },
          thicknessCm: 12,
          heightCm: 260,
          source: 'manual',
          confidence: null,
          detectionRunId: null,
        },
      },
      {},
    );
    const far = snapItem(input(pose(400, 6 + 45 + 2), { faces: lone.faces }));
    expect(far.snapped).toEqual([]);
    const high = snapItem(input(pose(200, 6 + 45 + 3), {}, { ...SOFA, elevationCm: 300, heightCm: 50 }));
    expect(high.snapped).toEqual([]);
  });

  it('a window frees the region above its sill: an item at 100-150 cm does not snap to the sill face', () => {
    const apt = fixtureDoc.apartment();
    const geo = computeWallGeometry(apt.walls, apt.openings);
    // win-1 on the top wall (face y = 10), x in [90, 210]; the 'top' wall's inner face runs at y = 10 (t = 20)
    const box: ItemBox = { widthCm: 60, depthCm: 40, heightCm: 50, elevationCm: 100 };
    const tall = snapItem({ ...input(pose(150, 10 + 20 + 3), {}, box), faces: geo.faces });
    expect(tall.snapped).toEqual([]);
    const low = snapItem({ ...input(pose(150, 10 + 20 + 3), {}, { ...box, elevationCm: 0 }), faces: geo.faces });
    expect(low.snapped[0]?.target.kind).toBe('wall');
  });

  it('snaps to item edges (R-43) and prefers walls', () => {
    const other = { id: 'o', box: { widthCm: 100, depthCm: 100, heightCm: 80, elevationCm: 0 }, pose: pose(200, 150) };
    // our left edge is at 250 - 100 = 150 + 4 from the other's right edge (x = 250); free in the room centre
    const r = snapItem(input(pose(354, 150), { others: [other] }));
    expect(r.pose.xCm).toBeCloseTo(350, 9);
    expect(r.snapped).toEqual([{ edge: 'left', target: { kind: 'item', id: 'o' } }]);
    // near the wall AND the item: the wall wins its axis, the item only gets the free one
    const both = snapItem(input(pose(120 + 4, 6 + 45 + 3), { others: [other] }));
    expect(both.snapped[0]?.target.kind).toBe('wall');
  });

  it('snaps the grid on free axes only (centre to 5 cm)', () => {
    const free = snapItem(input(pose(203.3, 140.1), { gridCm: 5 }));
    expect(free.pose).toMatchObject({ xCm: 205, yCm: 140 });
    expect(free.grid).toBe(true);
    const wall = snapItem(input(pose(203.3, 6 + 45 + 3), { gridCm: 5 }));
    expect(wall.pose.xCm).toBeCloseTo(205, 9);
    expect(wall.pose.yCm).toBeCloseTo(51, 9);
    const corner = snapItem(input(pose(110, 55), { gridCm: 5 }));
    expect(corner.grid).toBe(false);
  });

  const wallFace = (f: FaceSegment): { p: FaceSegment['p']; dx: number; dy: number } => ({
    p: f.p,
    dx: f.q.x - f.p.x,
    dy: f.q.y - f.p.y,
  });

  it('property: every wall-snapped edge is flush (gap 0) and parallel (angle 0); snapping is idempotent', () => {
    let wallSnaps = 0;
    let corners = 0;
    fc.assert(
      fc.property(
        fc.record({
          x: fc.double({ min: 20, max: 380, noNaN: true }),
          y: fc.double({ min: 20, max: 280, noNaN: true }),
          rot: fc.oneof(
            fc.double({ min: 0, max: 359.9, noNaN: true }),
            fc
              .tuple(fc.constantFrom(0, 90, 180, 270), fc.double({ min: -12, max: 12, noNaN: true }))
              .map(([base, noise]) => (base + noise + 360) % 360),
          ),
          w: fc.integer({ min: 20, max: 100 }),
          d: fc.integer({ min: 20, max: 80 }),
          tol: fc.double({ min: 2, max: 30, noNaN: true }),
        }),
        ({ x, y, rot, w, d, tol }) => {
          const box: ItemBox = { widthCm: w, depthCm: d, heightCm: 80, elevationCm: 0 };
          const r = snapItem(input(pose(x, y, rot), { toleranceCm: tol }, box));
          for (const s of r.snapped) {
            if (s.target.kind !== 'wall') continue;
            const frame = itemEdgeFrame(box, r.pose, s.edge);
            const face = s.target.face;
            const gap = (frame.mid.x - face.p.x) * face.normal.x + (frame.mid.y - face.p.y) * face.normal.y;
            expect(gap).toBeCloseTo(0, 6);
            const f = wallFace(face);
            expect(frame.dir.x * f.dy - frame.dir.y * f.dx).toBeCloseTo(0, 6);
          }
          const walls = r.snapped.filter((s) => s.target.kind === 'wall').length;
          if (walls > 0) wallSnaps++;
          if (walls > 1) corners++;
          const again = snapItem(input(r.pose, { toleranceCm: tol }, box));
          expect(again.pose.xCm).toBeCloseTo(r.pose.xCm, 6);
          expect(again.pose.yCm).toBeCloseTo(r.pose.yCm, 6);
        },
      ),
      { numRuns: FC_RUNS, seed: 20260101 },
    );
    // non-vacuity: the generator really produces snaps and corner snaps
    expect(wallSnaps).toBeGreaterThan(FC_RUNS * 0.15);
    expect(corners).toBeGreaterThan(0);
  });
});

describe('measureClearances (R-51)', () => {
  const box: ItemBox = { widthCm: 100, depthCm: 50, heightCm: 80, elevationCm: 0 };

  it('casts four rays along the local axes to the nearest wall face', () => {
    const c = measureClearances(box, pose(200, 100), roomGeo.faces);
    const by = Object.fromEntries(c.map((x) => [x.side, x.distanceCm]));
    expect(by.back).toBeCloseTo(100 - 25 - 6, 9); // up to the face at y = 6
    expect(by.front).toBeCloseTo(294 - 125, 9);
    expect(by.left).toBeCloseTo(200 - 50 - 6, 9);
    expect(by.right).toBeCloseTo(394 - 250, 9);
    expect(c.map((x) => x.side)).toEqual(['front', 'back', 'left', 'right']);
    const back = c.find((x) => x.side === 'back');
    expect(back?.from).toEqual({ x: 200, y: 75 });
    expect(back?.to.y).toBeCloseTo(6, 9);
  });

  it('follows the rotation (local axes) and omits sides beyond maxCm', () => {
    const c = measureClearances(box, pose(200, 100, 90), roomGeo.faces);
    const front = c.find((x) => x.side === 'front'); // front -> world -x
    expect(front?.distanceCm).toBeCloseTo(200 - 25 - 6, 9);
    const short = measureClearances(box, pose(200, 100), roomGeo.faces, 80);
    expect(short.map((x) => x.side)).toEqual(['back']);
  });

  it('ignores faces whose z-range misses the item and faces seen from behind', () => {
    const high = measureClearances({ ...box, elevationCm: 300, heightCm: 20 }, pose(200, 100), roomGeo.faces);
    expect(high).toEqual([]);
    // an item outside the room looks at the outer faces from the open side only
    const outside = measureClearances(box, pose(200, -100), roomGeo.faces);
    expect(outside.find((x) => x.side === 'front')?.distanceCm).toBeCloseTo(69, 9); // up to the outer face at y = -6
    expect(outside.find((x) => x.side === 'back')).toBeUndefined();
  });

  it('is 0 when the edge touches a face', () => {
    const c = measureClearances(box, pose(200, 6 + 25), roomGeo.faces);
    expect(c.find((x) => x.side === 'back')?.distanceCm).toBeCloseTo(0, 9);
  });
});

describe('snapMeasurePoint (R-52)', () => {
  const placed = [item('a', 200, 150, 100, 60)];

  it('wall corners beat wall faces; faces beat nothing', () => {
    // inner corner of the room is at (6, 6)
    expect(snapMeasurePoint({ x: 8, y: 9 }, roomGeo, [], 8)).toEqual({ point: { x: 6, y: 6 }, target: 'wall-corner' });
    const face = snapMeasurePoint({ x: 100, y: 9 }, roomGeo, [], 8);
    expect(face.target).toBe('wall-face');
    expect(face.point.x).toBeCloseTo(100, 9);
    expect(face.point.y).toBeCloseTo(6, 9);
    expect(snapMeasurePoint({ x: 100, y: 30 }, roomGeo, [], 8)).toEqual({ point: { x: 100, y: 30 }, target: null });
  });

  it('item corners and edges', () => {
    // item spans x 150..250, y 120..180
    expect(snapMeasurePoint({ x: 152, y: 118 }, roomGeo, placed, 5)).toEqual({
      point: { x: 150, y: 120 },
      target: 'item-corner',
    });
    const edge = snapMeasurePoint({ x: 200, y: 183 }, roomGeo, placed, 5);
    expect(edge.target).toBe('item-edge');
    expect(edge.point.y).toBeCloseTo(180, 9);
  });

  it('a corner within tolerance wins over a nearer edge', () => {
    const r = snapMeasurePoint({ x: 154, y: 120.2 }, roomGeo, placed, 5);
    expect(r.target).toBe('item-corner');
  });
});
