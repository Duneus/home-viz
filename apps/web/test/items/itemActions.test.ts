import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../../src/editor/actions/registry';
import type { ActionId, NudgeArgs } from '../../src/editor/actions/types';
import type { AppStoreApi } from '../../src/store/store';
import { makeStore } from '../support/stubOps';

const run = (store: AppStoreApi, id: ActionId, args?: NudgeArgs) => ACTIONS[id].run({ store }, args);
const select = (store: AppStoreApi, ...ids: string[]) =>
  store.getState().setSelection({ kind: 'items', placementIds: ids });
const placement = (store: AppStoreApi, id: string) => store.getState().doc.placements[id];
const steps = (store: AppStoreApi) => store.getState().history.past.length;
const lock = (store: AppStoreApi, id: string) =>
  store.getState().execute('Lock', (d) => {
    const p = d.placements[id];
    if (p) p.locked = true;
  });

describe('item actions', () => {
  it('Delete removes the selection as one step and undo brings it back', () => {
    const store = makeStore();
    select(store, 'p1', 'p2');
    const before = steps(store);
    run(store, 'deleteSelection');
    expect(placement(store, 'p1')).toBeUndefined();
    expect(placement(store, 'p2')).toBeUndefined();
    expect(placement(store, 'p3')).toBeDefined(); // another layout
    expect(steps(store)).toBe(before + 1);
    expect(store.getState().selection).toEqual({ kind: 'none' });
    store.getState().undo();
    expect(placement(store, 'p1')).toBeDefined();
  });

  it('Delete also removes a locked item (the lock only stops moving and rotating)', () => {
    const store = makeStore();
    lock(store, 'p1');
    select(store, 'p1');
    run(store, 'deleteSelection');
    expect(placement(store, 'p1')).toBeUndefined();
  });

  it('Mod+D copies 20 cm to the lower right, on top, unlocked, with new lineages, and selects the copies', () => {
    const store = makeStore();
    lock(store, 'p1');
    select(store, 'p1', 'p2');
    run(store, 'duplicate');
    const all = Object.values(store.getState().doc.placements).filter((p) => p.layoutId === 'layout-1');
    expect(all).toHaveLength(4);
    const sel = store.getState().selection;
    expect(sel.kind).toBe('items');
    const ids = sel.kind === 'items' ? sel.placementIds : [];
    expect(ids).toHaveLength(2);
    const [a, b] = ids.map((id) => placement(store, id));
    expect([a?.xCm, a?.yCm]).toEqual([120, 120]);
    expect([b?.xCm, b?.yCm]).toEqual([220, 220]);
    expect(a?.locked).toBe(false);
    expect(a?.lineageId).not.toBe('lineage-p1');
    expect(b?.lineageId).not.toBe('lineage-p2');
    expect(a?.sortIndex).toBeGreaterThan(1);
  });

  it('R / Shift+R turn an item about its centre', () => {
    const store = makeStore();
    select(store, 'p1');
    run(store, 'rotateCw');
    expect(placement(store, 'p1')?.rotationDeg).toBe(90);
    run(store, 'rotateCcw');
    run(store, 'rotateCcw');
    expect(placement(store, 'p1')?.rotationDeg).toBe(270);
    expect([placement(store, 'p1')?.xCm, placement(store, 'p1')?.yCm]).toEqual([100, 100]);
  });

  it('a group turns about the centre of its bounding box (R-39)', () => {
    const store = makeStore();
    select(store, 'p1', 'p2');
    run(store, 'rotateCw');
    // p1 (100, 100) and p2 (200, 200): the bounding box centre is (150, 150), a quarter turn sends p1 to (200, 100).
    expect(placement(store, 'p1')?.xCm).toBeCloseTo(200, 6);
    expect(placement(store, 'p1')?.yCm).toBeCloseTo(100, 6);
  });

  it('rotating or nudging only locked items does nothing and says so', () => {
    const store = makeStore();
    lock(store, 'p1');
    select(store, 'p1');
    const before = steps(store);
    run(store, 'rotateCw');
    run(store, 'nudge', { dx: 1, dy: 0, stepCm: 1 });
    expect(steps(store)).toBe(before);
    expect(placement(store, 'p1')?.rotationDeg).toBe(0);
    expect(store.getState().toasts.filter((t) => t.text.includes('Locked'))).toHaveLength(1);
  });

  it('arrows nudge 1 cm, Shift+arrows 10 cm, and a burst is ONE history step', () => {
    const store = makeStore();
    select(store, 'p1');
    const before = steps(store);
    run(store, 'nudge', { dx: 1, dy: 0, stepCm: 1 });
    run(store, 'nudge', { dx: 1, dy: 0, stepCm: 1 });
    run(store, 'nudge', { dx: 0, dy: -1, stepCm: 10 });
    expect([placement(store, 'p1')?.xCm, placement(store, 'p1')?.yCm]).toEqual([102, 90]);
    expect(steps(store)).toBe(before + 1);
    store.getState().undo();
    expect([placement(store, 'p1')?.xCm, placement(store, 'p1')?.yCm]).toEqual([100, 100]);
  });

  it('a nudge moves the unlocked items of a mixed selection', () => {
    const store = makeStore();
    lock(store, 'p2');
    select(store, 'p1', 'p2');
    run(store, 'nudge', { dx: -1, dy: 0, stepCm: 10 });
    expect(placement(store, 'p1')?.xCm).toBe(90);
    expect(placement(store, 'p2')?.xCm).toBe(200);
  });

  it('L locks the selection; when everything is locked it unlocks', () => {
    const store = makeStore();
    select(store, 'p1', 'p2');
    run(store, 'toggleLock');
    expect([placement(store, 'p1')?.locked, placement(store, 'p2')?.locked]).toEqual([true, true]);
    run(store, 'toggleLock');
    expect([placement(store, 'p1')?.locked, placement(store, 'p2')?.locked]).toEqual([false, false]);
    lock(store, 'p1'); // mixed: lock the rest
    run(store, 'toggleLock');
    expect([placement(store, 'p1')?.locked, placement(store, 'p2')?.locked]).toEqual([true, true]);
  });

  it('do nothing without an item selection', () => {
    const store = makeStore();
    const before = steps(store);
    for (const id of ['deleteSelection', 'duplicate', 'rotateCw', 'toggleLock'] as const) run(store, id);
    expect(steps(store)).toBe(before);
  });
});
