import { describe, expect, it } from 'vitest';
import {
  addLayout,
  copyLayout,
  copyLayoutName,
  newLayoutName,
  removeLayout,
  renameLayoutTo,
  sortedLayouts,
} from '../../src/editor/actions/layouts';
import { ACTIONS } from '../../src/editor/actions/registry';
import type { AppStoreApi } from '../../src/store/store';
import { baseDoc, L1, L2, makeStore, placement, setPose } from '../support/stubOps';

const placementsOf = (store: AppStoreApi, layoutId: string) =>
  Object.values(store.getState().doc.placements).filter((p) => p.layoutId === layoutId);
const toastTexts = (store: AppStoreApi) => store.getState().toasts.map((t) => t.text);

describe('layout actions (R-59)', () => {
  it('New layout is empty, goes last, is named after the count and becomes active as one step', () => {
    const store = makeStore();
    const before = store.getState().history.past.length;
    const id = addLayout(store);
    expect(id).not.toBeNull();
    const doc = store.getState().doc;
    expect(sortedLayouts(doc).map((l) => l.name)).toEqual(['Layout 1', 'Layout 2', 'Layout 3']);
    expect(placementsOf(store, id as string)).toEqual([]);
    expect(store.getState().view.activeLayoutId).toBe(id);
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('never repeats a name that is in use', () => {
    const doc = baseDoc();
    expect(newLayoutName(doc)).toBe('Layout 3');
    const l2 = doc.layouts[L2];
    if (l2) l2.name = 'Layout 3';
    expect(newLayoutName(doc)).toBe('Layout 4');
    expect(copyLayoutName(doc, 'Layout 1')).toBe('Layout 1 copy');
    doc.layouts.x = { id: 'x', name: 'Layout 1 copy', sortOrder: 5, createdAt: '2026-01-01T00:00:00.000Z' };
    expect(copyLayoutName(doc, 'Layout 1')).toBe('Layout 1 copy 2');
    expect(copyLayoutName(doc, 'n'.repeat(80))).toHaveLength(80);
  });

  it('Duplicate copies the placements with NEW ids and the SAME lineage ids, and activates the copy', () => {
    const store = makeStore();
    const id = copyLayout(store, L1) as string;
    const copies = placementsOf(store, id);
    expect(copies.map((p) => p.lineageId).sort()).toEqual(['lineage-p1', 'lineage-p2']);
    expect(copies.map((p) => p.id)).not.toContain('p1');
    expect(store.getState().doc.layouts[id]?.name).toBe('Layout 1 copy');
    expect(store.getState().view.activeLayoutId).toBe(id);
    expect(placementsOf(store, L1)).toHaveLength(2); // the source is untouched
  });

  it('Rename trims, and refuses a name another layout has', () => {
    const store = makeStore();
    expect(renameLayoutTo(store, L1, '  Living room  ')).toBe(true);
    expect(store.getState().doc.layouts[L1]?.name).toBe('Living room');
    expect(renameLayoutTo(store, L2, 'living ROOM')).toBe(false);
    expect(toastTexts(store)).toContain('A layout named "living ROOM" already exists');
    expect(renameLayoutTo(store, L2, '   ')).toBe(false);
    expect(store.getState().doc.layouts[L2]?.name).toBe('Layout 2');
  });

  it('Delete removes the layout and its placements; Undo restores both and switches to it (R-05b)', () => {
    const store = makeStore(undefined, { activeLayoutId: L1 });
    expect(removeLayout(store, L2)).toBe(true);
    expect(store.getState().doc.layouts[L2]).toBeUndefined();
    expect(placementsOf(store, L2)).toEqual([]);
    expect(store.getState().view.activeLayoutId).toBe(L1);

    store.getState().undo();
    expect(store.getState().doc.layouts[L2]?.name).toBe('Layout 2');
    expect(placementsOf(store, L2).map((p) => p.id)).toEqual(['p3']);
    expect(store.getState().view.activeLayoutId).toBe(L2);
  });

  it('deleting the active layout falls back to another one; undo brings it back and selects it again', () => {
    const store = makeStore(undefined, { activeLayoutId: L1 });
    removeLayout(store, L1);
    expect(store.getState().view.activeLayoutId).toBe(L2);
    store.getState().undo();
    expect(placementsOf(store, L1)).toHaveLength(2);
    expect(store.getState().view.activeLayoutId).toBe(L1);
    store.getState().redo();
    expect(store.getState().doc.layouts[L1]).toBeUndefined();
    expect(store.getState().view.activeLayoutId).toBe(L2);
  });

  it('the toast action undoes the delete, but only while it is still the last step', () => {
    const store = makeStore();
    removeLayout(store, L2);
    const undo = store.getState().toasts.find((t) => t.text === 'Deleted layout "Layout 2"')?.action;
    expect(undo?.label).toBe('Undo');
    undo?.run();
    expect(store.getState().doc.layouts[L2]).toBeDefined();
    expect(store.getState().view.activeLayoutId).toBe(L2);

    removeLayout(store, L2);
    const stale = store.getState().toasts.filter((t) => t.text === 'Deleted layout "Layout 2"')[1]?.action;
    store.getState().execute('Move', setPose('p1', 5, 5));
    stale?.run();
    expect(store.getState().doc.layouts[L2]).toBeUndefined(); // nothing else was undone
    expect(store.getState().doc.placements.p1?.xCm).toBe(5);
  });

  it('the last layout cannot be deleted', () => {
    const store = makeStore();
    removeLayout(store, L2);
    expect(removeLayout(store, L1)).toBe(false);
    expect(store.getState().doc.layouts[L1]).toBeDefined();
    expect(toastTexts(store)).toContain('a project needs at least one layout');
  });

  it('registry actions work on the active layout', () => {
    const store = makeStore();
    ACTIONS.duplicateLayout.run({ store });
    expect(Object.keys(store.getState().doc.layouts)).toHaveLength(3);
    const copy = store.getState().view.activeLayoutId as string;
    ACTIONS.deleteLayout.run({ store });
    expect(store.getState().doc.layouts[copy]).toBeUndefined();
    ACTIONS.newLayout.run({ store });
    expect(Object.keys(store.getState().doc.layouts)).toHaveLength(3);
  });

  it('Compare needs two layouts', () => {
    const store = makeStore();
    removeLayout(store, L2);
    ACTIONS.toggleCompare.run({ store });
    expect(toastTexts(store)).toContain('Create a second layout to compare');
  });

  it('a new layout is empty even when the others hold items', () => {
    const doc = baseDoc();
    doc.placements.p4 = placement('p4', L1, 0, 0, 2);
    const store = makeStore(doc);
    const id = addLayout(store) as string;
    expect(placementsOf(store, id)).toEqual([]);
  });
});
