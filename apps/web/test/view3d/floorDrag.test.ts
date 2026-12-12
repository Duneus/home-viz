import type { ItemSnapResult } from '@hvm/domain';
import { describe, expect, it, vi } from 'vitest';
import { runCaptures } from '../../src/editor/keyboard/capture';
import { selectRenderDoc } from '../../src/store/selectors';
import {
  cmPerScreenPx3d,
  createFloorDrag,
  type FloorDragHost,
  planePointOfRay,
} from '../../src/view3d/interaction/floorDrag';
import { pickPlacement, pickPlacementHit } from '../../src/view3d/interaction/picking';
import { baseDoc, L1, makeStore } from '../support/stubOps';

/** A camera straight above the plan with one pixel per centimetre: client (x, y) looks down at plan (x, y). */
function topDownHost(over: Partial<FloorDragHost> = {}): FloorDragHost & { orbit: boolean[] } {
  const orbit: boolean[] = [];
  return {
    rayAt: (x, y) => ({ origin: [x / 100, 3, y / 100], dir: [0, -1, 0] }),
    viewportHeightPx: () => 800,
    fovDeg: () => 50,
    setOrbitEnabled: (e) => orbit.push(e),
    occluded: () => false,
    ...over,
    orbit,
  };
}
const mouse = (x: number, y: number, o: { shiftKey?: boolean; altKey?: boolean } = {}) => ({
  clientX: x,
  clientY: y,
  shiftKey: o.shiftKey ?? false,
  altKey: o.altKey ?? false,
});
const key = (o: { key: string; shiftKey?: boolean }) => ({ shiftKey: false, ...o }) as KeyboardEvent;
const pose = (store: ReturnType<typeof makeStore>, id: string) => {
  const p = store.getState().doc.placements[id];
  return p && [p.xCm, p.yCm, p.rotationDeg];
};

describe('picking', () => {
  const doc = baseDoc();
  const placements = [doc.placements.p1, doc.placements.p2].flatMap((p) => (p ? [p] : []));
  const down = (x: number, z: number, y = 10) => ({
    origin: [x, y, z] as [number, number, number],
    dir: [0, -1, 0] as [number, number, number],
  });

  it('hits the box of the item below the ray and reports the distance to its top', () => {
    const hit = pickPlacementHit(down(1, 1), placements);
    expect(hit?.id).toBe('p1');
    expect(hit?.distanceM).toBeCloseTo(10 - 0.5, 6);
  });

  it('misses empty floor and the space beside an item', () => {
    expect(pickPlacement(down(5, 5), placements)).toBeNull();
    expect(pickPlacement(down(1.45, 1), placements)).toBeNull(); // 80 cm wide: x in 60..140
  });

  it('follows the rotation of the item (a quarter turn swaps width and depth)', () => {
    const turned = placements.map((p) => (p.id === 'p1' ? { ...p, rotationDeg: 90 } : p));
    expect(pickPlacement(down(1.35, 1), placements)).toBe('p1'); // within the 80 cm width
    expect(pickPlacement(down(1.35, 1), turned)).toBeNull(); // the item is now 60 cm wide
    expect(pickPlacement(down(1, 1.35), turned)).toBe('p1'); // and 80 cm deep
  });

  it('raises the box by the elevation and lets the nearest item win', () => {
    const high = placements.map((p) => (p.id === 'p1' ? { ...p, elevationCm: 100 } : p));
    expect(pickPlacementHit(down(1, 1), high)?.distanceM).toBeCloseTo(10 - 1.5, 6);
    const stacked = [
      ...placements,
      { ...(placements[0] as (typeof placements)[number]), id: 'above', elevationCm: 60 },
    ];
    expect(pickPlacement(down(1, 1), stacked)).toBe('above');
  });
});

describe('planePointOfRay', () => {
  it('meets the plane at the given height, in plan cm', () => {
    const p = planePointOfRay({ origin: [1, 3, 2], dir: [0.5, -1, 0] }, 1);
    expect(p?.x).toBeCloseTo(200, 6);
    expect(p?.y).toBeCloseTo(200, 6);
  });

  it('gives nothing at the horizon, behind the camera or beyond the world', () => {
    expect(planePointOfRay({ origin: [0, 3, 0], dir: [1, 0, 0] }, 0)).toBeNull();
    expect(planePointOfRay({ origin: [0, 3, 0], dir: [0, 1, 0] }, 0)).toBeNull();
    expect(planePointOfRay({ origin: [0, 3, 0], dir: [1, -0.001, 0] }, 0)).toBeNull();
  });

  it('converts to cm per screen pixel with the pinhole formula', () => {
    expect(cmPerScreenPx3d(10, 50, 1000)).toBeCloseTo((2 * 10 * Math.tan((25 * Math.PI) / 180) * 100) / 1000, 9);
  });
});

describe('floor drag controller', () => {
  it('a click on an item selects it, a click on empty floor clears the selection', () => {
    const store = makeStore();
    const host = topDownHost();
    const drag = createFloorDrag(store, host);
    expect(drag.pointerDown(mouse(100, 100))).toBe(true);
    drag.pointerUp(mouse(100, 100));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(store.getState().gesture).toBeNull();

    expect(drag.pointerDown(mouse(500, 500))).toBe(false);
    drag.pointerUp(mouse(500, 500));
    expect(store.getState().selection.kind).toBe('none');
  });

  it('an orbit drag over empty space leaves the selection alone', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(500, 500));
    drag.pointerMove(mouse(540, 520));
    drag.pointerUp(mouse(540, 520));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
  });

  it('Shift adds to and removes from the selection, like the 2D select tool', () => {
    const store = makeStore();
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(100, 100));
    drag.pointerUp(mouse(100, 100));
    drag.pointerDown(mouse(200, 200, { shiftKey: true }));
    drag.pointerUp(mouse(200, 200, { shiftKey: true }));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1', 'p2'] });
    drag.pointerDown(mouse(200, 200, { shiftKey: true }));
    drag.pointerUp(mouse(200, 200, { shiftKey: true }));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
  });

  it('pressing an item of a group keeps the group for a drag but narrows to it on a plain click', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(100, 100));
    drag.pointerUp(mouse(100, 100));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });

    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(130, 100));
    drag.pointerUp(mouse(130, 100));
    expect(pose(store, 'p1')).toEqual([130, 100, 0]);
    expect(pose(store, 'p2')).toEqual([230, 200, 0]);
  });

  it('drags on the floor plane: orbit off, live preview from the 3D view, one history step, orbit back on', () => {
    const store = makeStore();
    const host = topDownHost();
    const drag = createFloorDrag(store, host);
    const steps = store.getState().history.past.length;

    drag.pointerDown(mouse(100, 100));
    expect(host.orbit).toEqual([false]);
    drag.pointerMove(mouse(101, 101)); // under the 3 px threshold
    expect(store.getState().gesture).toBeNull();
    drag.pointerMove(mouse(140, 150));
    drag.pointerMove(mouse(160, 170));

    const g = store.getState().gesture;
    expect(g?.kind).toBe('item-drag');
    expect(g?.meta.sourceView).toBe('3d');
    const live = selectRenderDoc(store.getState()).placements.p1;
    expect([live?.xCm, live?.yCm]).toEqual([160, 170]);
    expect(pose(store, 'p1')).toEqual([100, 100, 0]); // the document waits for the release

    drag.pointerUp(mouse(160, 170));
    expect(pose(store, 'p1')).toEqual([160, 170, 0]);
    expect(store.getState().history.past.length).toBe(steps + 1);
    expect(host.orbit).toEqual([false, true]);
    store.getState().undo();
    expect(pose(store, 'p1')).toEqual([100, 100, 0]);
  });

  it('keeps the grabbed point under the cursor: the pressed height sets the plane', () => {
    const store = makeStore();
    // A camera looking down at 45 degrees from the south: client x = plan x, client y = plan y at the floor.
    const host = topDownHost({
      rayAt: (x, y) => ({ origin: [x / 100, 10, y / 100 + 10], dir: [0, -Math.SQRT1_2, -Math.SQRT1_2] }),
    });
    const drag = createFloorDrag(store, host);
    // The ray through client (100, 100) enters the box (top at 50 cm) in front of its centre.
    drag.pointerDown(mouse(100, 100, { altKey: true }));
    drag.pointerMove(mouse(100, 130, { altKey: true }));
    drag.pointerMove(mouse(100, 160, { altKey: true }));
    // The pressed point (front face, 30 cm up) sets the plane: the item follows the cursor there, 60 cm for 60 px.
    expect(store.getState().gesture?.preview.placements.p1?.yCm).toBeCloseTo(160, 3);
    drag.pointerUp(mouse(100, 160, { altKey: true }));
  });

  it('Alt turns snapping off, a snap near a wall is taken otherwise (same pipeline as 2D)', () => {
    const snapped = makeStore();
    const a = createFloorDrag(snapped, topDownHost());
    a.pointerDown(mouse(200, 200));
    a.pointerMove(mouse(200, 60));
    a.pointerMove(mouse(200, 38)); // the top edge ends 2 cm from the wall face at y = 6: inside the 10 px tolerance
    expect(
      (snapped.getState().gesture?.meta.snap as ItemSnapResult | null)?.snapped.map((s) => [s.edge, s.target.kind]),
    ).toEqual([['back', 'wall']]);
    a.pointerUp(mouse(200, 38));
    expect(pose(snapped, 'p2')).toEqual([200, 36, 0]);

    const free = makeStore();
    const b = createFloorDrag(free, topDownHost());
    b.pointerDown(mouse(200, 200, { altKey: true }));
    b.pointerMove(mouse(200, 60, { altKey: true }));
    b.pointerMove(mouse(200, 38, { altKey: true }));
    expect(free.getState().gesture?.meta.snap).toBeNull();
    b.pointerUp(mouse(200, 38, { altKey: true }));
    expect(pose(free, 'p2')).toEqual([200, 38, 0]);
  });

  it('R and Shift+R turn the item while dragging, and are swallowed', () => {
    const store = makeStore();
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(130, 130));
    expect(runCaptures(key({ key: 'r' }))).toBe(true);
    expect(store.getState().gesture?.preview.placements.p1?.rotationDeg).toBe(90);
    runCaptures(key({ key: 'R', shiftKey: true }));
    expect(store.getState().gesture?.preview.placements.p1?.rotationDeg).toBe(0);
    expect(runCaptures(key({ key: 'x' }))).toBe(false);
    runCaptures(key({ key: 'r' }));
    drag.pointerUp(mouse(130, 130));
    expect(pose(store, 'p1')?.[2]).toBe(90);
    expect(runCaptures(key({ key: 'r' }))).toBe(false); // the capture is gone
  });

  it('Esc cancels: no step, the item is where it was, orbit is back', () => {
    const store = makeStore();
    const host = topDownHost();
    const drag = createFloorDrag(store, host);
    const steps = store.getState().history.past.length;
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(150, 150));
    store.getState().cancelGesture(); // the Esc cascade
    drag.gestureEnded();
    drag.pointerMove(mouse(170, 170));
    drag.pointerUp(mouse(170, 170));
    expect(store.getState().gesture).toBeNull();
    expect(pose(store, 'p1')).toEqual([100, 100, 0]);
    expect(store.getState().history.past.length).toBe(steps);
    expect(host.orbit).toEqual([false, true]);
    expect(runCaptures(key({ key: 'r' }))).toBe(false);
  });

  it('cancel() (lost pointer, unmount) drops a running drag', () => {
    const store = makeStore();
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(150, 150));
    drag.cancel();
    expect(store.getState().gesture).toBeNull();
    expect(pose(store, 'p1')).toEqual([100, 100, 0]);
  });

  it('a locked item can be selected but not dragged, and says why', () => {
    const store = makeStore();
    store.getState().execute('Lock', (d) => {
      const p = d.placements.p1;
      if (p) p.locked = true;
    });
    const drag = createFloorDrag(store, topDownHost());
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(150, 150));
    drag.pointerUp(mouse(150, 150));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(store.getState().gesture).toBeNull();
    expect(pose(store, 'p1')).toEqual([100, 100, 0]);
    expect(store.getState().toasts.map((t) => t.text)).toContain('This item is locked. Press L to unlock it.');
  });

  it('items behind a wall are not picked, and nothing is picked outside Furnish', () => {
    const store = makeStore();
    const hidden = createFloorDrag(store, topDownHost({ occluded: () => true }));
    expect(hidden.pointerDown(mouse(100, 100))).toBe(false);
    expect(store.getState().selection.kind).toBe('none');

    store.getState().setStep('setup');
    const setup = createFloorDrag(store, topDownHost());
    expect(setup.pointerDown(mouse(100, 100))).toBe(false);
    expect(store.getState().selection.kind).toBe('none');
  });

  it('only the active layout is pickable', () => {
    const store = makeStore(baseDoc(), { activeLayoutId: L1 });
    const drag = createFloorDrag(store, topDownHost());
    expect(drag.pointerDown(mouse(150, 150))).toBe(false); // p3 belongs to layout 2
  });

  it('hover reports the item under the pointer and whether it is locked', () => {
    const store = makeStore();
    const drag = createFloorDrag(store, topDownHost());
    expect(drag.hover(mouse(100, 100))).toEqual({ id: 'p1', locked: false });
    expect(drag.hover(mouse(500, 500))).toBeNull();
  });

  it('survives a pointer that leaves the floor (no meeting with the plane): the last preview stays', () => {
    const store = makeStore();
    const host = topDownHost();
    let flat = false;
    const drag = createFloorDrag(store, {
      ...host,
      rayAt: (x, y) => (flat ? { origin: [0, 1, 0], dir: [1, 0, 0] } : host.rayAt(x, y)),
    });
    drag.pointerDown(mouse(100, 100));
    drag.pointerMove(mouse(140, 140));
    flat = true;
    const spy = vi.spyOn(store.getState(), 'updateGesture');
    drag.pointerMove(mouse(200, 200));
    expect(spy).not.toHaveBeenCalled();
    expect(store.getState().gesture?.preview.placements.p1?.xCm).toBe(140);
    drag.pointerUp(mouse(200, 200));
  });
});
