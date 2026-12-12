import { DEFAULT_APP_SETTINGS, type Id } from '@hvm/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beginItemDrag } from '../../src/editor/gestures/itemDrag';
import { beginItemRotate } from '../../src/editor/gestures/itemRotate';
import type { GesturePointer } from '../../src/editor/gestures/types';
import { globalStore } from '../../src/store/globalStore';
import { selectRenderDoc, selectWarnings } from '../../src/store/selectors';
import type { AppStoreApi } from '../../src/store/store';
import { makeStore, setPose } from '../support/stubOps';

/*
 * baseDoc: wall w1 along y = 0 (x 0..300) and w2 along x = 300 (y 0..300), both 12 cm thick, so their inner faces are
 * y = 6 and x = 294. p1 is 80 x 60 at (100, 100), p2 80 x 60 at (200, 200).
 */
const at = (x: number, y: number, o: Partial<GesturePointer> = {}): GesturePointer => ({
  world: { x, y },
  toleranceCm: 10,
  alt: false,
  shift: false,
  sourceView: '2d',
  ...o,
});
const previewOf = (store: AppStoreApi, id: Id) => selectRenderDoc(store.getState()).placements[id];
const meta = (store: AppStoreApi) => store.getState().gesture?.meta;

beforeEach(() => globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } }));
afterEach(() => globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } }));

describe('item drag snapping (R-42, R-43, R-44)', () => {
  it('snaps an item 3 cm from a wall flush to it and highlights the edge', () => {
    const store = makeStore();
    // grab the centre; the item's top edge (y - 30) would be 3 cm from the wall face (y = 6)
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39));
    const p = previewOf(store, 'p1');
    expect(p?.yCm).toBeCloseTo(36, 6); // 6 + 30: flush
    expect(p?.xCm).toBe(150);
    const snap = meta(store)?.snap;
    expect(snap && 'snapped' in snap && snap.snapped.map((s) => s.edge)).toEqual(['back']);
    drag.commit();
    expect(store.getState().doc.placements.p1?.yCm).toBeCloseTo(36, 6);
  });

  it('snaps to the corner on both axes', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(250, 40)); // right edge 290 (4 cm from x = 294), top edge 10 (4 cm from y = 6)
    const p = previewOf(store, 'p1');
    expect([p?.xCm, p?.yCm]).toEqual([254, 36]);
  });

  it('rotates a slightly tilted item exactly parallel to the wall', () => {
    const store = makeStore();
    store.getState().execute('Tilt', setPose('p1', 100, 100, 4));
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 40));
    expect(previewOf(store, 'p1')?.rotationDeg).toBeCloseTo(0, 6);
  });

  it('does not stick: the proposal comes from the pointer every frame', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39));
    expect(previewOf(store, 'p1')?.yCm).toBeCloseTo(36, 6);
    drag.move(at(150, 80)); // far from the wall again
    expect(previewOf(store, 'p1')?.yCm).toBe(80);
    expect(meta(store)?.snap).toBeNull();
  });

  it('Alt disables all snapping', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39, { alt: true }));
    expect(previewOf(store, 'p1')?.yCm).toBe(39);
    expect(meta(store)?.snap).toBeNull();
  });

  it('the Snap switch off disables it too', () => {
    globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS, snapping: false } });
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39));
    expect(previewOf(store, 'p1')?.yCm).toBe(39);
  });

  it('the tolerance is the pointer tolerance: 2 cm does not reach a wall 3 cm away', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100, { toleranceCm: 2 }));
    drag.move(at(150, 39, { toleranceCm: 2 }));
    expect(previewOf(store, 'p1')?.yCm).toBe(39);
  });

  it('snaps the centre to the 5 cm grid when it is on and nothing else snaps', () => {
    globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS, grid: true } });
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(152, 102));
    const p = previewOf(store, 'p1');
    expect([p?.xCm, p?.yCm]).toEqual([150, 100]);
  });

  it('abuts another item flush (R-43)', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    // p2 spans x 160..240, y 170..230. p1 (60 deep) centred at y 138: bottom edge 168, 2 cm above p2's top edge.
    drag.move(at(200, 138));
    expect(previewOf(store, 'p1')?.yCm).toBeCloseTo(140, 6);
  });

  it('a group moves rigidly and snaps by its first item', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1', 'p2'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39));
    const [a, b] = [previewOf(store, 'p1'), previewOf(store, 'p2')];
    expect(a?.yCm).toBeCloseTo(36, 6);
    expect(a?.xCm).toBe(150);
    expect((b?.xCm ?? 0) - (a?.xCm ?? 0)).toBe(100); // the offset between them is kept
    expect((b?.yCm ?? 0) - (a?.yCm ?? 0)).toBeCloseTo(100, 6);
  });

  it('R during the drag turns the item a quarter and the result is still snapped and absolute', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.rotate(90);
    drag.move(at(150, 41)); // rotated: 60 wide, 80 deep, so the top edge is at y - 40 = 1 (inside the wall)
    const p = previewOf(store, 'p1');
    expect(p?.rotationDeg).toBe(90);
    expect(p?.yCm).toBeCloseTo(46, 6); // pulled out flush: 6 + 40
    const before = store.getState().history.past.length;
    drag.commit();
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().doc.placements.p1?.rotationDeg).toBe(90);
  });
});

describe('item drag feedback (R-50, R-51)', () => {
  it('lists the nearest wall faces of each side, within 500 cm', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 100, { alt: true }));
    const bySide = Object.fromEntries((meta(store)?.clearances ?? []).map((c) => [c.side, c.distanceCm]));
    expect(bySide.back).toBeCloseTo(64, 6); // top edge y = 70, wall face y = 6
    expect(bySide.right).toBeCloseTo(104, 6); // right edge x = 190, face x = 294
  });

  it('warns about the dragged item on the way, never blocks, and clears when it leaves', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(200, 200, { alt: true })); // on top of p2
    expect(meta(store)?.warnings.map((w) => [w.kind, w.placementId, w.otherId])).toEqual([['item-item', 'p1', 'p2']]);
    expect(previewOf(store, 'p1')?.xCm).toBe(200); // not blocked
    drag.move(at(120, 120, { alt: true }));
    expect(meta(store)?.warnings).toEqual([]);
  });

  it('a wall hit shows as item-wall', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(230, 20, { alt: true })); // top edge y = -10: through the wall, clear of the door
    expect(meta(store)?.warnings.map((w) => w.kind)).toEqual(['item-wall']);
  });

  it('the dragged items are not warned against their own start pose', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(105, 100, { alt: true }));
    expect(meta(store)?.warnings).toEqual([]);
  });

  it('measures a group by its bounding box', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1', 'p2'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(0, 0, { alt: true }));
    // bounding box x 60..240 -> right edge 240, wall face x = 294
    const right = meta(store)?.clearances.find((c) => c.side === 'right');
    expect(right?.distanceCm).toBeCloseTo(54, 6);
  });

  it('rotating with the handle gives the same warnings and distances', () => {
    const store = makeStore();
    store.getState().execute('Close', setPose('p1', 200, 200));
    const rotate = beginItemRotate(store, ['p1'], at(240, 200));
    rotate.move(at(200, 260, { shift: false }));
    expect(meta(store)?.warnings.map((w) => w.kind)).toEqual(['item-item']);
    expect(meta(store)?.clearances.length).toBeGreaterThan(0);
  });
});

describe('door swing (R-48)', () => {
  it('an item in the swing of the confirmed door blocks it', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(100, -50, { alt: true })); // the swing opens to the -y side of w1
    expect(meta(store)?.warnings.map((w) => w.kind)).toContain('blocks-door');
  });
});

describe('drag-warning symmetry (A§7.3)', () => {
  it('a stationary item stops being red when the dragged item leaves it, and turns red when it arrives', () => {
    const store = makeStore();
    store.getState().execute('Overlap', setPose('p1', 205, 205));
    const red = (id: Id) => (selectWarnings(store.getState()).get(id)?.length ?? 0) > 0;
    expect([red('p1'), red('p2')]).toEqual([true, true]);

    const drag = beginItemDrag(store, ['p1'], { x: 205, y: 205 }, at(205, 205));
    expect([red('p1'), red('p2')]).toEqual([true, true]); // still overlapping at the start

    drag.move(at(100, 100, { alt: true }));
    expect([red('p1'), red('p2')]).toEqual([false, false]); // the committed pair is dropped from BOTH items

    drag.move(at(210, 210, { alt: true }));
    expect([red('p1'), red('p2')]).toEqual([true, true]); // and the live one shows on both

    drag.cancel();
    expect([red('p1'), red('p2')]).toEqual([true, true]); // committed state again
  });

  it('after the commit the full pass agrees with the live feedback', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(200, 200, { alt: true }));
    const live = selectWarnings(store.getState());
    drag.commit();
    const full = selectWarnings(store.getState());
    expect([...full.keys()].sort()).toEqual([...live.keys()].sort());
    expect(full.get('p2')?.map((w) => [w.kind, w.otherId])).toEqual([['item-item', 'p1']]);
  });

  it('an item that is not dragged keeps its other warnings during a drag', () => {
    const store = makeStore();
    store.getState().execute('Into the wall', setPose('p2', 200, 20)); // p2 overlaps wall w1
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(100, 150, { alt: true }));
    expect(
      selectWarnings(store.getState())
        .get('p2')
        ?.map((w) => w.kind),
    ).toEqual(['item-wall']);
  });
});
