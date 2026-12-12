import { describe, expect, it } from 'vitest';
import { beginItemDrag } from '../../src/editor/gestures/itemDrag';
import { beginItemRotate, dragRotation } from '../../src/editor/gestures/itemRotate';
import type { GesturePointer } from '../../src/editor/gestures/types';
import { selectRenderDoc } from '../../src/store/selectors';
import { baseDoc, makeStore } from '../support/stubOps';

const at = (x: number, y: number, o: Partial<GesturePointer> = {}): GesturePointer => ({
  world: { x, y },
  toleranceCm: 6,
  alt: false,
  shift: false,
  sourceView: '2d',
  ...o,
});

const pose = (store: ReturnType<typeof makeStore>, id: string) => {
  const p = store.getState().doc.placements[id];
  return p && { x: p.xCm, y: p.yCm, r: p.rotationDeg };
};

describe('beginItemDrag', () => {
  it('previews the move without touching the document, commits ONE history step', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(130, 150));
    drag.move(at(160, 180));
    expect(store.getState().gesture?.kind).toBe('item-drag');
    expect(pose(store, 'p1')).toEqual({ x: 100, y: 100, r: 0 });
    const preview = selectRenderDoc(store.getState()).placements.p1;
    expect([preview?.xCm, preview?.yCm]).toEqual([160, 180]);

    const before = store.getState().history.past.length;
    drag.commit();
    expect(pose(store, 'p1')).toEqual({ x: 160, y: 180, r: 0 });
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().gesture).toBeNull();
  });

  it('preview and commit are the same document', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1', 'p2'], { x: 150, y: 150 }, at(150, 150));
    drag.move(at(173.33, 91.77));
    const preview = selectRenderDoc(store.getState()).placements;
    drag.commit();
    expect(store.getState().doc.placements).toEqual(preview);
  });

  it('moves a group by the same offset and leaves locked items where they are', () => {
    const store = makeStore();
    store.getState().execute('Lock', (d) => {
      const p2 = d.placements.p2;
      if (p2) p2.locked = true;
    });
    const drag = beginItemDrag(store, ['p1', 'p2'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(50, 10));
    drag.commit();
    expect(pose(store, 'p1')).toEqual({ x: 150, y: 110, r: 0 });
    expect(pose(store, 'p2')).toEqual({ x: 200, y: 200, r: 0 });
  });

  it('a drag of only locked items starts no gesture', () => {
    const store = makeStore();
    store.getState().execute('Lock', (d) => {
      const p1 = d.placements.p1;
      if (p1) p1.locked = true;
    });
    const drag = beginItemDrag(store, ['p1'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(40, 40));
    drag.commit();
    expect(store.getState().gesture).toBeNull();
    expect(pose(store, 'p1')).toEqual({ x: 100, y: 100, r: 0 });
  });

  it('cancel leaves no step and no change', () => {
    const store = makeStore();
    const before = store.getState().history.past.length;
    const drag = beginItemDrag(store, ['p1'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(30, 30));
    drag.cancel();
    expect(store.getState().gesture).toBeNull();
    expect(store.getState().history.past.length).toBe(before);
    expect(pose(store, 'p1')).toEqual({ x: 100, y: 100, r: 0 });
  });

  it('R / Shift+R fold a quarter turn into the drag (A§7.3)', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(20, 0));
    drag.rotate(90);
    drag.rotate(90);
    drag.rotate(-90);
    const before = store.getState().history.past.length;
    drag.commit();
    expect(pose(store, 'p1')).toEqual({ x: 120, y: 100, r: 90 });
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('a group turn pivots about the bounding-box centre of the moved group', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1', 'p2'], { x: 0, y: 0 }, at(0, 0));
    drag.rotate(90);
    drag.commit();
    const p1 = store.getState().doc.placements.p1;
    const p2 = store.getState().doc.placements.p2;
    expect([p1?.rotationDeg, p2?.rotationDeg]).toEqual([90, 90]);
    // The centre between the two stays put: (150, 150).
    expect(((p1?.xCm ?? 0) + (p2?.xCm ?? 0)) / 2).toBeCloseTo(150, 6);
    expect(((p1?.yCm ?? 0) + (p2?.yCm ?? 0)) / 2).toBeCloseTo(150, 6);
  });

  it('keeps the last valid preview when the pointer leaves the world', () => {
    const store = makeStore();
    const drag = beginItemDrag(store, ['p1'], { x: 0, y: 0 }, at(0, 0));
    drag.move(at(40, 0));
    drag.move(at(9_999_999, 0));
    drag.commit();
    expect(pose(store, 'p1')?.x).toBe(140);
  });
});

describe('dragRotation (R-45)', () => {
  it('snaps to 90 degree steps by default', () => {
    expect(dragRotation(0, 30, false)).toBe(0);
    expect(dragRotation(0, 50, false)).toBe(90);
    expect(dragRotation(0, -80, false)).toBe(270);
    expect(dragRotation(90, 200, false)).toBe(270);
  });

  it('is free with Shift (1 degree) and sticks to right angles within 2 degrees', () => {
    expect(dragRotation(0, 37.4, true)).toBe(37);
    expect(dragRotation(0, 88.5, true)).toBe(90);
    expect(dragRotation(0, 92, true)).toBe(90);
    expect(dragRotation(0, 93, true)).toBe(93);
    expect(dragRotation(0, -1, true)).toBe(0);
    expect(dragRotation(350, 20, true)).toBe(10);
  });

  it('always returns [0, 360)', () => {
    for (const swept of [-725, -360, -1, 0, 359.9, 360, 721]) {
      for (const free of [false, true]) {
        const r = dragRotation(0, swept, free);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThan(360);
      }
    }
  });
});

describe('beginItemRotate', () => {
  // p1 sits at (100, 100); its handle is straight above it, so pressing there and moving to the right turns it +90.
  it('turns the item about its centre in 90 degree steps and commits one step', () => {
    const store = makeStore();
    const rotate = beginItemRotate(store, ['p1'], at(100, 40));
    rotate.move(at(130, 60));
    rotate.move(at(160, 100)); // pointer now to the right of the centre
    expect(store.getState().gesture?.kind).toBe('item-rotate');
    expect(selectRenderDoc(store.getState()).placements.p1?.rotationDeg).toBe(90);
    const before = store.getState().history.past.length;
    rotate.commit();
    expect(pose(store, 'p1')).toEqual({ x: 100, y: 100, r: 90 });
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('Shift rotates freely', () => {
    const store = makeStore();
    const rotate = beginItemRotate(store, ['p1'], at(100, 40));
    rotate.move(
      at(100 + 60 * Math.sin((37 * Math.PI) / 180), 100 - 60 * Math.cos((37 * Math.PI) / 180), { shift: true }),
    );
    rotate.commit();
    expect(pose(store, 'p1')?.r).toBe(37);
  });

  it('cancel restores the item and a locked item is inert', () => {
    const store = makeStore();
    const rotate = beginItemRotate(store, ['p1'], at(100, 40));
    rotate.move(at(170, 100));
    rotate.cancel();
    expect(pose(store, 'p1')?.r).toBe(0);
    expect(store.getState().gesture).toBeNull();

    const doc = baseDoc();
    const p1 = doc.placements.p1;
    if (p1) p1.locked = true;
    const locked = makeStore(doc);
    const inert = beginItemRotate(locked, ['p1'], at(100, 40));
    inert.move(at(170, 100));
    inert.commit();
    expect(locked.getState().gesture).toBeNull();
    expect(pose(locked, 'p1')?.r).toBe(0);
  });
});
