import type { Vec2 } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import {
  HANDLE_RADIUS_PX,
  hitTest,
  itemRotateHandle,
  itemsInRect,
  openingEnds,
  ROTATE_HANDLE_OFFSET_PX,
  structureInRect,
} from '../../src/plan2d/hit';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { AppStoreApi } from '../../src/store/store';
import { L1, makeStore, placement, setPose } from '../support/stubOps';

/** baseDoc: walls w1 (0,0)-(300,0) and w2 (300,0)-(300,300), door o1 on w1 at 100 (60..140), p1 (100,100), p2 (200,200). */
const input = (store: AppStoreApi) => selectPlanInput(store.getState());
const at = (x: number, y: number): Vec2 => ({ x, y });
const TOL = 6; // cm: 6 screen px at 1 cm/px

function setup(): AppStoreApi {
  const store = makeStore();
  store.getState().setStep('setup');
  return store;
}

describe('hitTest, Plan setup', () => {
  it('finds a wall within the tolerance of its body and misses beyond it', () => {
    const store = setup();
    expect(hitTest(at(200, 4), TOL, input(store))).toEqual({ kind: 'wall', wallId: 'w1' });
    expect(hitTest(at(200, 12), TOL, input(store))).toEqual({ kind: 'wall', wallId: 'w1' }); // 6 cm half thickness + tol
    expect(hitTest(at(200, 20), TOL, input(store))).toBeNull();
  });

  it('prefers an opening to the wall it sits in', () => {
    const store = setup();
    expect(hitTest(at(100, 0), TOL, input(store))).toEqual({ kind: 'opening', openingId: 'o1', part: 'body' });
    expect(hitTest(at(200, 0), TOL, input(store))).toEqual({ kind: 'wall', wallId: 'w1' });
  });

  it('never finds items (R-27)', () => {
    const store = setup();
    expect(hitTest(at(100, 100), TOL, input(store))).toBeNull();
  });

  it('finds the endpoint handles of selected walls first, and only of selected walls', () => {
    const store = setup();
    expect(hitTest(at(300, 3), TOL, input(store))).toEqual({ kind: 'wall', wallId: expect.any(String) });
    store.getState().setSelection({ kind: 'structure', wallIds: ['w1'], openingIds: [] });
    expect(hitTest(at(300, 3), TOL, input(store))).toEqual({ kind: 'wall-endpoint', ref: { wallId: 'w1', end: 'b' } });
    expect(hitTest(at(0, 0), TOL, input(store))).toEqual({ kind: 'wall-endpoint', ref: { wallId: 'w1', end: 'a' } });
    expect(hitTest(at(150, 0), TOL, input(store))).toEqual({ kind: 'wall', wallId: 'w1' });
  });

  it('finds the resize handles of a selected opening', () => {
    const store = setup();
    store.getState().setSelection({ kind: 'structure', wallIds: [], openingIds: ['o1'] });
    const doc = store.getState().doc;
    const o = doc.openings.o1;
    const w = doc.walls.w1;
    if (!o || !w) throw new Error('fixture');
    const ends = openingEnds(w, o);
    expect(ends.start.x).toBeCloseTo(60);
    expect(ends.end.x).toBeCloseTo(140);
    expect(hitTest(ends.end, TOL, input(store))).toEqual({ kind: 'opening', openingId: 'o1', part: 'end' });
    expect(hitTest(ends.start, TOL, input(store))).toEqual({ kind: 'opening', openingId: 'o1', part: 'start' });
    expect(hitTest(at(100, 0), TOL, input(store))).toEqual({ kind: 'opening', openingId: 'o1', part: 'body' });
  });
});

describe('hitTest, Furnish', () => {
  it('finds items and never walls (R-27)', () => {
    const store = makeStore();
    expect(hitTest(at(100, 100), TOL, input(store))).toEqual({ kind: 'item', placementId: 'p1' });
    expect(hitTest(at(150, 0), TOL, input(store))).toBeNull();
    expect(hitTest(at(100, 0), TOL, input(store))).toBeNull();
  });

  it('only looks at the layout being shown', () => {
    const store = makeStore();
    expect(hitTest(at(150, 150), TOL, input(store))).toBeNull(); // p3 belongs to layout 2
  });

  it('picks the top-most overlapping item by sortIndex', () => {
    const store = makeStore();
    store.getState().execute('add', (d) => {
      d.placements.p9 = placement('p9', L1, 110, 100, 5);
    });
    expect(hitTest(at(105, 100), TOL, input(store))).toEqual({ kind: 'item', placementId: 'p9' });
  });

  it('respects the rotation of an item', () => {
    const store = makeStore();
    store.getState().execute('rotate', setPose('p1', 100, 100, 90));
    // p1 is 80 wide x 60 deep; rotated 90 degrees it covers y 60..140 and x 70..130.
    expect(hitTest(at(100, 135), TOL, input(store))).toEqual({ kind: 'item', placementId: 'p1' });
    expect(hitTest(at(135, 100), TOL, input(store))).toBeNull();
  });

  it('finds the rotation handle of the single selected item before the items', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const p = store.getState().doc.placements.p1;
    if (!p) throw new Error('fixture');
    const handle = itemRotateHandle(p, 1);
    expect(handle).toEqual({ x: 100, y: 100 - 30 - ROTATE_HANDLE_OFFSET_PX });
    expect(hitTest(handle, TOL, input(store))).toEqual({ kind: 'item-rotate', placementId: 'p1' });
    expect(hitTest(at(100, 100), TOL, input(store))).toEqual({ kind: 'item', placementId: 'p1' });
  });

  it('keeps the rotation handle at a constant screen distance', () => {
    const store = makeStore();
    const p = store.getState().doc.placements.p1;
    if (!p) throw new Error('fixture');
    const near = itemRotateHandle(p, 1);
    const far = itemRotateHandle(p, 4);
    expect(100 - 30 - far.y).toBeCloseTo(4 * ROTATE_HANDLE_OFFSET_PX);
    expect(near.y).toBeGreaterThan(far.y);
  });

  it('has no rotation handle for locked items or multi-selections', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    const p = store.getState().doc.placements.p1;
    if (!p) throw new Error('fixture');
    expect(hitTest(itemRotateHandle(p, 1), TOL, input(store))).toBeNull();
    store.getState().execute('lock', (d) => {
      const q = d.placements.p1;
      if (q) q.locked = true;
    });
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    expect(hitTest(itemRotateHandle(p, 1), TOL, input(store))).toBeNull();
  });

  it('exports the handle radius used by drawing', () => {
    expect(HANDLE_RADIUS_PX).toBeGreaterThan(0);
  });
});

describe('rectangle selection', () => {
  it('Plan setup: walls touched by the rectangle, openings whose centre is inside', () => {
    const store = setup();
    const sel = structureInRect(input(store), at(80, -20), at(120, 20));
    expect(sel).toEqual({ kind: 'structure', wallIds: ['w1'], openingIds: ['o1'] });
  });

  it('Plan setup: a rectangle crossing a wall without containing an end selects it', () => {
    const store = setup();
    expect(structureInRect(input(store), at(140, -10), at(160, 10))).toEqual({
      kind: 'structure',
      wallIds: ['w1'],
      openingIds: [],
    });
    expect(structureInRect(input(store), at(150, 50), at(200, 80))).toEqual({ kind: 'none' });
  });

  it('Furnish: items touched by the rectangle, also when it lies inside an item', () => {
    const store = makeStore();
    expect(itemsInRect(input(store), at(90, 90), at(110, 110))).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(itemsInRect(input(store), at(0, 0), at(500, 500))).toEqual({ kind: 'items', placementIds: ['p1', 'p2'] });
    expect(itemsInRect(input(store), at(400, 400), at(500, 500))).toEqual({ kind: 'none' });
  });
});
