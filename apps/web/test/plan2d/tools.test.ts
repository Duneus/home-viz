import type { Vec2 } from '@hvm/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { beginMarquee } from '../../src/editor/gestures/marquee';
import { panTool } from '../../src/editor/tools/pan';
import { selectTool, toggleSelection } from '../../src/editor/tools/select';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { hitTest, marqueeSelection } from '../../src/plan2d/hit';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { AppStoreApi } from '../../src/store/store';
import { makeStore } from '../support/stubOps';

/** 1 screen px = 1 cm; screen = world. */
function ctxOf(store: AppStoreApi): ToolContext {
  return {
    store,
    hitTest: (world, tolPx = 6) => hitTest(world, tolPx, selectPlanInput(store.getState())),
    requestText: () => {},
  };
}
const ptr = (x: number, y: number, o: Partial<PointerInput> = {}): PointerInput => ({
  world: { x, y },
  screen: { x, y },
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1,
  view: '2d',
  ...o,
});

function click(store: AppStoreApi, x: number, y: number, o: Partial<PointerInput> = {}) {
  const c = ctxOf(store);
  selectTool.onPointerDown?.(ptr(x, y, o), c);
  selectTool.onPointerUp?.(ptr(x, y, o), c);
}
function drag(store: AppStoreApi, from: Vec2, to: Vec2, o: Partial<PointerInput> = {}) {
  const c = ctxOf(store);
  selectTool.onPointerDown?.(ptr(from.x, from.y, o), c);
  selectTool.onPointerMove?.(ptr((from.x + to.x) / 2, (from.y + to.y) / 2, o), c);
  selectTool.onPointerMove?.(ptr(to.x, to.y, o), c);
  selectTool.onPointerUp?.(ptr(to.x, to.y, o), c);
}

const items = (...ids: string[]) => ({ kind: 'items', placementIds: ids });
const structure = (wallIds: string[], openingIds: string[] = []) => ({ kind: 'structure', wallIds, openingIds });

afterEach(() => {
  selectTool.deactivate?.(ctxOf(makeStore()));
});

describe('select tool, Furnish', () => {
  it('selects the item under the pointer and clears on empty space', () => {
    const store = makeStore();
    click(store, 100, 100);
    expect(store.getState().selection).toEqual(items('p1'));
    click(store, 600, 600);
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('shift-click adds and removes', () => {
    const store = makeStore();
    click(store, 100, 100);
    click(store, 200, 200, { shift: true });
    expect(store.getState().selection).toEqual(items('p1', 'p2'));
    click(store, 100, 100, { shift: true });
    expect(store.getState().selection).toEqual(items('p2'));
  });

  it('a click on one of several selected items narrows the selection, a drag keeps it', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    drag(store, { x: 100, y: 100 }, { x: 130, y: 130 });
    expect(store.getState().selection).toEqual(items('p1', 'p2'));
    click(store, 200, 200);
    expect(store.getState().selection).toEqual(items('p2'));
  });

  it('a drag on empty space draws a marquee and selects what it touches', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr(0, 0), c);
    selectTool.onPointerMove?.(ptr(150, 150), c);
    expect(store.getState().toolOverlay).toEqual({ kind: 'marquee', a: { x: 0, y: 0 }, b: { x: 150, y: 150 } });
    selectTool.onPointerUp?.(ptr(150, 150), c);
    expect(store.getState().toolOverlay).toBeNull();
    expect(store.getState().selection).toEqual(items('p1'));
  });

  it('shift + marquee adds to the selection', () => {
    const store = makeStore();
    click(store, 200, 200);
    drag(store, { x: 0, y: 0 }, { x: 150, y: 150 }, { shift: true });
    expect(store.getState().selection).toEqual(items('p2', 'p1'));
  });

  it('a tiny movement is still a click, not a marquee', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr(600, 600), c);
    selectTool.onPointerMove?.(ptr(601, 600), c);
    expect(store.getState().toolOverlay).toBeNull();
    selectTool.onPointerUp?.(ptr(601, 600), c);
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('Esc (cancel) abandons a marquee without selecting', () => {
    const store = makeStore();
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr(0, 0), c);
    selectTool.onPointerMove?.(ptr(150, 150), c);
    expect(selectTool.cancel?.(c)).toBe(true);
    expect(store.getState().toolOverlay).toBeNull();
    selectTool.onPointerUp?.(ptr(150, 150), c);
    expect(store.getState().selection).toEqual({ kind: 'none' });
    expect(selectTool.cancel?.(c)).toBe(false);
  });

  it('hover sets the hit in the store', () => {
    const store = makeStore();
    selectTool.onHover?.(ptr(100, 100), ctxOf(store));
    expect(store.getState().hover).toEqual({ kind: 'item', placementId: 'p1' });
    selectTool.onHover?.(ptr(600, 600), ctxOf(store));
    expect(store.getState().hover).toBeNull();
  });

  it('only the primary button selects', () => {
    const store = makeStore();
    click(store, 100, 100, { button: 2 });
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });
});

describe('select tool, Plan setup', () => {
  it('selects walls and openings, never items', () => {
    const store = makeStore();
    store.getState().setStep('setup');
    click(store, 200, 0);
    expect(store.getState().selection).toEqual(structure(['w1']));
    click(store, 100, 0);
    expect(store.getState().selection).toEqual(structure([], ['o1']));
    click(store, 100, 100);
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('shift-click mixes walls and openings', () => {
    const store = makeStore();
    store.getState().setStep('setup');
    click(store, 200, 0);
    click(store, 100, 0, { shift: true });
    expect(store.getState().selection).toEqual(structure(['w1'], ['o1']));
  });

  it('marquee uses the structure filter', () => {
    const store = makeStore();
    store.getState().setStep('setup');
    drag(store, { x: 250, y: -50 }, { x: 350, y: 50 });
    expect(store.getState().selection).toEqual(structure(['w1', 'w2']));
  });

  it('offers a hint for each step', () => {
    const store = makeStore();
    expect(selectTool.hint(store.getState())).toMatch(/item/i);
    store.getState().setStep('setup');
    expect(selectTool.hint(store.getState())).toMatch(/wall/i);
  });
});

describe('toggleSelection', () => {
  it('keeps the selection for a "none" target and clears when the last one is removed', () => {
    expect(toggleSelection(items('a') as never, { kind: 'none' })).toEqual(items('a'));
    expect(toggleSelection(items('a') as never, items('a') as never)).toEqual({ kind: 'none' });
    expect(toggleSelection({ kind: 'none' }, items('a') as never)).toEqual(items('a'));
  });
});

describe('beginMarquee', () => {
  it('commit selects through the caller filter; cancel selects nothing', () => {
    const store = makeStore();
    const filter = (a: Vec2, b: Vec2) => marqueeSelection(selectPlanInput(store.getState()), a, b);
    const start = { world: { x: 0, y: 0 }, toleranceCm: 6, alt: false, shift: false, sourceView: '2d' as const };
    const g = beginMarquee(store, start.world, filter, start);
    g.move({ ...start, world: { x: 120, y: 120 } });
    expect(store.getState().toolOverlay?.kind).toBe('marquee');
    g.commit();
    expect(store.getState().toolOverlay).toBeNull();
    expect(store.getState().selection).toEqual(items('p1'));

    store.getState().setSelection({ kind: 'none' });
    const h = beginMarquee(store, start.world, filter, start);
    h.cancel();
    expect(store.getState().toolOverlay).toBeNull();
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('does not wipe an overlay that belongs to another tool', () => {
    const store = makeStore();
    const g = beginMarquee(store, { x: 0, y: 0 }, () => ({ kind: 'none' }), {
      world: { x: 0, y: 0 },
      toleranceCm: 6,
      alt: false,
      shift: false,
      sourceView: '2d',
    });
    store.getState().setOverlay({ kind: 'region', a: { x: 0, y: 0 }, b: { x: 5, y: 5 } });
    g.cancel();
    expect(store.getState().toolOverlay?.kind).toBe('region');
  });
});

describe('pan tool', () => {
  it('moves the camera by the pointer delta divided by the zoom', () => {
    const store = makeStore();
    store.getState().setCamera2D({ cx: 100, cy: 100, zoom: 2 });
    const c = ctxOf(store);
    panTool.onPointerDown?.(ptr(50, 50), c);
    expect(panTool.cursor(store.getState())).toBe('grabbing');
    panTool.onPointerMove?.(ptr(70, 40), c);
    expect(store.getState().view.camera2D).toEqual({ cx: 90, cy: 105, zoom: 2 });
    panTool.onPointerMove?.(ptr(90, 40), c);
    expect(store.getState().view.camera2D).toEqual({ cx: 80, cy: 105, zoom: 2 });
    panTool.onPointerUp?.(ptr(90, 40), c);
    panTool.onPointerMove?.(ptr(200, 200), c);
    expect(store.getState().view.camera2D).toEqual({ cx: 80, cy: 105, zoom: 2 });
    expect(panTool.cursor(store.getState())).toBe('grab');
  });

  it('does nothing while the camera is still being fitted (null)', () => {
    const store = makeStore();
    const c = ctxOf(store);
    panTool.onPointerDown?.(ptr(0, 0), c);
    panTool.onPointerMove?.(ptr(10, 10), c);
    expect(store.getState().view.camera2D).toBeNull();
    panTool.onPointerUp?.(ptr(10, 10), c);
  });
});
