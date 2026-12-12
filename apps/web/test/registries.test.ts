import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../src/editor/actions/registry';
import { ACTION_IDS } from '../src/editor/actions/types';
import { SHORTCUTS } from '../src/editor/keyboard/shortcuts';
import { TOOLS } from '../src/editor/tools/registry';
import { EXPORT_ITEMS } from '../src/export/exportItems';
import { INSPECTOR_SECTIONS } from '../src/panels/inspector/registry';
import { LAYERS } from '../src/plan2d/layers';
import { confirmLeave } from '../src/store/navigationGuard';
import type { AppStoreApi, ToolId } from '../src/store/store';
import { registerTestHook } from '../src/testing/hooks';
import { ModelBoxesFallback } from '../src/view3d/ModelBoxesFallback';
import { ModelItems } from '../src/view3d/ModelItems';
import { STATUS_SLOTS } from '../src/workspace/statusSlots';

const TOOL_IDS: ToolId[] = [
  'select',
  'pan',
  'calibrate',
  'wall',
  'door',
  'window',
  'measure',
  'detect-region',
  'eyedropper',
];

const fakeStore = (selection: unknown) => ({ getState: () => ({ selection }) }) as unknown as AppStoreApi;

describe('seam registries are complete', () => {
  it('has a tool for every ToolId', () => {
    expect(Object.keys(TOOLS).sort()).toEqual([...TOOL_IDS].sort());
    for (const id of TOOL_IDS) expect(TOOLS[id].id).toBe(id);
  });

  it('has an action for every ActionId', () => {
    expect(Object.keys(ACTIONS).sort()).toEqual([...ACTION_IDS].sort());
    for (const id of ACTION_IDS) {
      expect(ACTIONS[id].id).toBe(id);
      expect(ACTIONS[id].label.length).toBeGreaterThan(0);
    }
  });

  it('binds every shortcut to a registered action, with no key bound twice', () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of SHORTCUTS) expect(ACTIONS[s.action]).toBeDefined();
    for (const s of SHORTCUTS.filter((x) => x.action === 'nudge')) expect(s.args).toBeDefined();
  });

  it('paints the 2D layers in the fixed order', () => {
    expect(LAYERS.map((l) => l.id)).toEqual([
      'raster',
      'grid',
      'walls',
      'openings',
      'suggestedOpenings',
      'proposal',
      'mask',
      'items',
      'diff',
      'selection',
      'handles',
      'overlays',
      'snapHighlight',
      'dragLabels',
      'exportDecor',
    ]);
  });

  it('lists inspector sections, export entries and status slots', () => {
    expect(INSPECTOR_SECTIONS.map((s) => s.id)).toEqual(['wall', 'opening', 'placement', 'project']);
    expect(EXPORT_ITEMS.map((e) => e.id)).toEqual(['png3d', 'png2d', 'csv']);
    expect(STATUS_SLOTS.map((s) => s.id)).toEqual(['cursor', 'scale', 'zoom', 'snap', 'warnings']);
  });

  it('ModelItems re-exports the WP-11 fallback until WP-41 replaces it', () => {
    expect(ModelItems).toBe(ModelBoxesFallback);
  });
});

describe('stub behaviour', () => {
  it('actions throw a message naming the owner', () => {
    expect(() => ACTIONS.newLayout.run({ store: fakeStore({ kind: 'none' }) })).toThrowError(
      'not implemented: actions.layouts.newLayout (WP-42)',
    );
  });

  it('selection-dependent actions dispatch on selection.kind', () => {
    expect(() => ACTIONS.deleteSelection.run({ store: fakeStore({ kind: 'none' }) })).not.toThrow();
    expect(() =>
      ACTIONS.deleteSelection.run({ store: fakeStore({ kind: 'structure', wallIds: [], openingIds: [] }) }),
<<<<<<< HEAD
    ).not.toThrow(); // WP-20 landed: nothing selected, nothing to delete
    expect(() => ACTIONS.deleteSelection.run({ store: fakeStore({ kind: 'items', placementIds: [] }) })).toThrowError(
      '(WP-30)',
    );
=======
    ).toThrowError('(WP-20)');
    // WP-30 is implemented: the item actions run and ignore an empty selection.
    expect(() => ACTIONS.deleteSelection.run({ store: fakeStore({ kind: 'items', placementIds: [] }) })).not.toThrow();
>>>>>>> apartment-furniture-plann-c40251fc
    expect(() => ACTIONS.flipSwing.run({ store: fakeStore({ kind: 'items', placementIds: [] }) })).not.toThrow();
  });

  it('confirmLeave allows leaving when no project is open', async () => {
    await expect(confirmLeave()).resolves.toBe(true);
  });
});

describe('registerTestHook', () => {
  it('installs window.__hvm hooks and unregisters them', () => {
    const host = globalThis as typeof globalThis & { __hvm?: Record<string, unknown> };
    const getDoc = () => {
      throw new Error('unused');
    };
    const off = registerTestHook('getDoc', getDoc);
    expect(host.__hvm?.getDoc).toBe(getDoc);
    off();
    expect(host.__hvm?.getDoc).toBeUndefined();
  });

  it('does not remove a hook that was replaced by a later registration', () => {
    const host = globalThis as typeof globalThis & { __hvm?: Record<string, unknown> };
    const first = () => ({ deltasMs: [] });
    const second = () => ({ deltasMs: [1] });
    const offFirst = registerTestHook('frameStats', first);
    registerTestHook('frameStats', second);
    offFirst();
    expect(host.__hvm?.frameStats).toBe(second);
  });
});
