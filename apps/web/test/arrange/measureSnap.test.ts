import { DEFAULT_APP_SETTINGS } from '@hvm/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatDistance, measureTool } from '../../src/editor/tools/measure';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { globalStore } from '../../src/store/globalStore';
import type { AppStoreApi } from '../../src/store/store';
import { makeStore } from '../support/stubOps';

/*
 * baseDoc: walls along y = 0 and x = 300 (12 cm thick), so the inner corner is (294, 6); p1 is 80 x 60 at (100, 100):
 * its corners are (60, 70), (140, 70), (140, 130), (60, 130).
 */
const ctxOf = (store: AppStoreApi): ToolContext => ({ store, hitTest: () => null, requestText: () => {} });
const ptr = (x: number, y: number, o: Partial<PointerInput> = {}): PointerInput => ({
  world: { x, y },
  screen: { x, y },
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1, // snap radius: 8 px = 8 cm, capped at 5 cm
  view: '2d',
  ...o,
});
const overlay = (store: AppStoreApi) => {
  const o = store.getState().toolOverlay;
  return o?.kind === 'measure' ? o : null;
};

let store: AppStoreApi;
beforeEach(() => {
  globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } });
  store = makeStore();
});
afterEach(() => {
  measureTool.deactivate?.(ctxOf(store));
  globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } });
});

const click = (x: number, y: number, o: Partial<PointerInput> = {}) => {
  measureTool.onPointerDown?.(ptr(x, y, o), ctxOf(store));
  measureTool.onPointerUp?.(ptr(x, y, o), ctxOf(store));
};

describe('measure snapping (R-52, M6)', () => {
  it('snaps the clicks to an item corner and a wall corner within the tolerance', () => {
    click(63, 73); // near the item corner (60, 70)
    expect(overlay(store)).toMatchObject({ a: { x: 60, y: 70 } });
    click(292, 8); // near the inner wall corner (294, 6)
    expect(overlay(store)).toMatchObject({ b: { x: 294, y: 6 }, snapped: true });
    const o = overlay(store);
    expect(o?.a && o.b && Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y)).toBeCloseTo(Math.hypot(234, 64), 6);
  });

  it('snaps onto a wall face and an item edge', () => {
    click(200, 9); // 3 cm from the face y = 6
    expect(overlay(store)?.a).toEqual({ x: 200, y: 6 });
    click(100, 126); // 4 cm inside the item's bottom edge y = 130
    expect(overlay(store)?.b).toEqual({ x: 100, y: 130 });
  });

  it('does not snap beyond the tolerance, which grows with the zoom out up to a few centimetres', () => {
    click(200, 20);
    expect(overlay(store)?.a).toEqual({ x: 200, y: 20 });
    measureTool.cancel?.(ctxOf(store));
    click(200, 9, { cmPerScreenPx: 1 }); // 8 px = 8 cm, capped at 5: 3 cm away snaps
    expect(overlay(store)?.a).toEqual({ x: 200, y: 6 });
    measureTool.cancel?.(ctxOf(store));
    click(200, 20, { cmPerScreenPx: 4.2 }); // 54 % zoom: 8 px would be 33 cm, still 5
    expect(overlay(store)?.a).toEqual({ x: 200, y: 20 });
  });

  it('Alt, and the Snap switch, turn it off', () => {
    click(200, 9, { alt: true });
    expect(overlay(store)?.a).toEqual({ x: 200, y: 9 });
    measureTool.cancel?.(ctxOf(store));
    globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS, snapping: false } });
    click(200, 9);
    expect(overlay(store)?.a).toEqual({ x: 200, y: 9 });
  });

  it('Shift keeps the second point on a 0/45/90 degree line from the first', () => {
    click(200, 100, { alt: true });
    measureTool.onHover?.(ptr(300, 112, { shift: true }), ctxOf(store));
    const o = overlay(store);
    expect(o?.b?.y).toBeCloseTo(100, 9);
    expect(o?.b?.x).toBeCloseTo(200 + Math.hypot(100, 12), 9);
    expect(o?.snapped).toBe(false);
  });

  it('shows where the first click would snap before it is made, and clears when it moves away', () => {
    measureTool.onHover?.(ptr(63, 73), ctxOf(store));
    expect(overlay(store)).toEqual({ kind: 'measure', a: { x: 60, y: 70 }, b: null, snapped: true });
    measureTool.onHover?.(ptr(200, 250), ctxOf(store));
    expect(store.getState().toolOverlay).toBeNull();
  });

  it('keeps the finished measurement while the mouse moves; Esc clears; the next click starts a new one', () => {
    click(200, 100, { alt: true });
    click(260, 100, { alt: true });
    measureTool.onHover?.(ptr(63, 73), ctxOf(store));
    expect(overlay(store)).toMatchObject({ a: { x: 200, y: 100 }, b: { x: 260, y: 100 } });
    expect(measureTool.hint(store.getState())).toContain(formatDistance(60));
    expect(measureTool.cancel?.(ctxOf(store))).toBe(true);
    expect(store.getState().toolOverlay).toBeNull();
  });
});
