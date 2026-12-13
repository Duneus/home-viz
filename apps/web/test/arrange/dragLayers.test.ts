import { DEFAULT_APP_SETTINGS } from '@hvm/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beginItemDrag } from '../../src/editor/gestures/itemDrag';
import { dragLabelsLayer } from '../../src/plan2d/layers/dragLabels';
import { snapHighlightLayer } from '../../src/plan2d/layers/snapHighlight';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, RenderContext } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import { globalStore } from '../../src/store/globalStore';
import { makeStore } from '../support/stubOps';

/** Records the text and the strokes a layer draws. */
function recorder() {
  const texts: string[] = [];
  const strokes: string[] = [];
  const state = { fillStyle: '', strokeStyle: '', lineWidth: 1 };
  const ctx = new Proxy(state as unknown as Ctx2D, {
    get(target, prop: string) {
      if (prop in target) return (target as unknown as Record<string, unknown>)[prop];
      if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
      return (...args: unknown[]) => {
        if (prop === 'fillText') texts.push(String(args[0]));
        if (prop === 'stroke') strokes.push(`${state.strokeStyle}@${state.lineWidth}`);
      };
    },
    set(target, prop: string, value) {
      (target as unknown as Record<string, unknown>)[prop] = value;
      return true;
    },
  });
  return { ctx, texts, strokes };
}

const at = (x: number, y: number, alt = false) => ({
  world: { x, y },
  toleranceCm: 10,
  alt,
  shift: false,
  sourceView: '2d' as const,
});

function paint(store: ReturnType<typeof makeStore>, layer: typeof dragLabelsLayer) {
  const r = recorder();
  const vp = new Viewport({ cx: 150, cy: 150, zoom: 1 }, 600, 600, 1);
  const rc: RenderContext = { ctx: r.ctx, vp, input: selectPlanInput(store.getState()), pxPerCssPx: 1 };
  layer.draw(rc);
  return r;
}

beforeEach(() => globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } }));
afterEach(() => globalStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } }));

describe('dragLabels (R-51)', () => {
  it('draws nothing without a selection or a gesture', () => {
    const store = makeStore();
    expect(paint(store, dragLabelsLayer).texts).toEqual([]);
  });

  it('a single selected item at rest shows its size and distances to the walls; a group or Plan setup shows nothing', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const { texts } = paint(store, dragLabelsLayer);
    expect(texts).toContain('80 × 60 cm');
    expect(texts).toContain('154 cm'); // to the wall on its right (face x = 294, edge x = 140)

    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    expect(paint(store, dragLabelsLayer).texts).toEqual([]);

    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    store.getState().setStep('setup');
    expect(paint(store, dragLabelsLayer).texts).toEqual([]);
  });

  it('hides the labels of the selected item while the Measure tool is active', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    expect(paint(store, dragLabelsLayer).texts.length).toBeGreaterThan(0);
    store.getState().setTool('measure');
    expect(paint(store, dragLabelsLayer).texts).toEqual([]);
  });

  it('labels the size and every distance in whole centimetres while an item is dragged', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100, true));
    drag.move(at(200.4, 100, true));
    const { texts } = paint(store, dragLabelsLayer);
    expect(texts).toContain('80 × 60 cm');
    expect(texts).toContain('64 cm'); // to the wall behind (face y = 6, edge y = 70)
    expect(texts).toContain('54 cm'); // to the wall on the right (face x = 294, edge x = 240.4)
    expect(texts.filter((t) => /^\d+ cm$/.test(t)).length).toBe(2);
  });

  it('shows the bounding box of a group', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p2'] });
    beginItemDrag(store, ['p1', 'p2'], { x: 0, y: 0 }, at(0, 0, true));
    expect(paint(store, dragLabelsLayer).texts).toContain('180 × 160 cm');
  });
});

describe('snapHighlight (R-42)', () => {
  it('highlights the snapped edge, and nothing when snapping did not happen', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    const drag = beginItemDrag(store, ['p1'], { x: 100, y: 100 }, at(100, 100));
    drag.move(at(150, 39));
    expect(paint(store, snapHighlightLayer).strokes.some((s) => s.startsWith('#12a150'))).toBe(true);
    drag.move(at(150, 39, true));
    expect(paint(store, snapHighlightLayer).strokes).toEqual([]);
  });
});
