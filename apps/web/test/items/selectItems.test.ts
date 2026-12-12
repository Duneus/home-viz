import type { Vec2 } from '@hvm/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { selectTool } from '../../src/editor/tools/select';
import { selectItems } from '../../src/editor/tools/selectItems';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { hitTest, itemRotateHandle } from '../../src/plan2d/hit';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { AppStoreApi } from '../../src/store/store';
import { baseDoc, makeStore } from '../support/stubOps';

/** 1 screen px = 1 cm; screen = world. */
const ctxOf = (store: AppStoreApi): ToolContext => ({
  store,
  hitTest: (world, tolPx = 6) => hitTest(world, tolPx, selectPlanInput(store.getState())),
  requestText: () => {},
});
const ptr = (p: Vec2, o: Partial<PointerInput> = {}): PointerInput => ({
  world: p,
  screen: p,
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1,
  view: '2d',
  ...o,
});

function drag(store: AppStoreApi, from: Vec2, to: Vec2, o: Partial<PointerInput> = {}) {
  const c = ctxOf(store);
  selectTool.onPointerDown?.(ptr(from, o), c);
  selectTool.onPointerMove?.(ptr({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, o), c);
  selectTool.onPointerMove?.(ptr(to, o), c);
  selectTool.onPointerUp?.(ptr(to, o), c);
}
const p1 = (store: AppStoreApi) => store.getState().doc.placements.p1;

afterEach(() => {
  selectTool.deactivate?.(ctxOf(makeStore()));
});

describe('select tool in Furnish: moving items', () => {
  it('pressing an unselected item selects it and a drag moves it as ONE step', () => {
    const store = makeStore();
    const before = store.getState().history.past.length;
    drag(store, { x: 100, y: 100 }, { x: 160, y: 130 }, { alt: true }); // Alt: no snapping (the p2 item is 10 cm away)
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect([p1(store)?.xCm, p1(store)?.yCm]).toEqual([160, 130]);
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('shows the move live through the gesture preview, not the document', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr({ x: 100, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 120, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 140, y: 100 }), c);
    expect(store.getState().gesture?.kind).toBe('item-drag');
    expect(p1(store)?.xCm).toBe(100);
    expect(store.getState().gesture?.preview.placements.p1?.xCm).toBe(140);
    selectTool.onPointerUp?.(ptr({ x: 140, y: 100 }), c);
    expect(store.getState().gesture).toBeNull();
  });

  it('a click without movement moves nothing and makes no history step', () => {
    const store = makeStore();
    const before = store.getState().history.past.length;
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr({ x: 100, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 101, y: 100 }), c);
    selectTool.onPointerUp?.(ptr({ x: 101, y: 100 }), c);
    expect(store.getState().history.past.length).toBe(before);
    expect(store.getState().gesture).toBeNull();
  });

  it('dragging one of several selected items moves the whole group', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    drag(store, { x: 100, y: 100 }, { x: 130, y: 100 });
    expect(p1(store)?.xCm).toBe(130);
    expect(store.getState().doc.placements.p2?.xCm).toBe(230);
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1', 'p2'] });
  });

  it('a locked item does not move and says why; nothing is recorded', () => {
    const doc = baseDoc();
    const locked = doc.placements.p1;
    if (locked) locked.locked = true;
    const store = makeStore(doc);
    const before = store.getState().history.past.length;
    drag(store, { x: 100, y: 100 }, { x: 160, y: 130 });
    expect([p1(store)?.xCm, p1(store)?.yCm]).toEqual([100, 100]);
    expect(store.getState().history.past.length).toBe(before);
    expect(store.getState().toasts.some((t) => t.text.includes('locked'))).toBe(true);
  });

  it('Esc (tool.cancel) mid-drag restores the item', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr({ x: 100, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 150, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 180, y: 100 }), c);
    expect(selectTool.cancel?.(c)).toBe(true);
    selectTool.onPointerUp?.(ptr({ x: 180, y: 100 }), c);
    expect(p1(store)?.xCm).toBe(100);
    expect(store.getState().gesture).toBeNull();
  });

  it('R during a drag folds a quarter turn into the same step', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr({ x: 100, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 120, y: 100 }), c);
    selectTool.onPointerMove?.(ptr({ x: 140, y: 100 }), c);
    const before = store.getState().history.past.length;
    const consumed = selectItems.onKeyDown?.(
      { key: 'r', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false } as KeyboardEvent,
      c,
    );
    expect(consumed).toBe(true);
    selectTool.onPointerUp?.(ptr({ x: 140, y: 100 }), c);
    expect(p1(store)).toMatchObject({ xCm: 140, yCm: 100, rotationDeg: 90 });
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('R is not consumed when nothing is being dragged', () => {
    const store = makeStore();
    expect(selectItems.onKeyDown?.({ key: 'r' } as KeyboardEvent, ctxOf(store))).toBe(false);
  });
});

describe('select tool in Furnish: rotation handle', () => {
  it('dragging the handle of the selected item rotates it in 90 degree steps', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const item = p1(store);
    if (!item) throw new Error('no p1');
    const handle = itemRotateHandle(item, 1);
    const before = store.getState().history.past.length;
    drag(store, handle, { x: 200, y: 100 });
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(p1(store)).toMatchObject({ xCm: 100, yCm: 100, rotationDeg: 90 });
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('a locked item offers no handle', () => {
    const doc = baseDoc();
    const locked = doc.placements.p1;
    if (locked) locked.locked = true;
    const store = makeStore(doc);
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    if (!locked) throw new Error('no p1');
    drag(store, itemRotateHandle(locked, 1), { x: 200, y: 100 });
    expect(p1(store)?.rotationDeg).toBe(0);
  });
});

describe('cursor and hint', () => {
  it('shows what a drag will do', () => {
    const store = makeStore();
    expect(selectItems.hint(store.getState())).toBe('');
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    expect(selectItems.hint(store.getState())).toMatch(/Drag to move/);
    store.getState().setHover({ kind: 'item', placementId: 'p1' });
    expect(selectItems.cursor(store.getState())).toBe('move');
    store.getState().setHover({ kind: 'item-rotate', placementId: 'p1' });
    expect(selectItems.cursor(store.getState())).toBe('grab');
  });
});
