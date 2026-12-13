// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanController } from '../../src/plan2d/controller';
import { makeStore } from '../support/stubOps';

/** A ResizeObserver that never calls back: the callback is what arrives late under load. */
class SilentResizeObserver {
  observe() {}
  disconnect() {}
}

const rectOf = (top: number, height: number): DOMRect =>
  ({ left: 0, top, width: 600, height, right: 600, bottom: top + height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

describe('PlanController size tracking', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', SilentResizeObserver);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps client and world points through the element size as laid out now, not as last observed', () => {
    const els = {
      root: document.createElement('div'),
      raster: document.createElement('canvas'),
      scene: document.createElement('canvas'),
    };
    let layout = { top: 93, height: 737 };
    // the root and the scene canvas fill the same box
    for (const el of [els.root, els.scene]) el.getBoundingClientRect = () => rectOf(layout.top, layout.height);
    const store = makeStore();
    store.getState().setCamera2D({ cx: 500, cy: 300, zoom: 1 });
    const c = new PlanController(store, els, null, false);
    c.start();
    expect(c.clientOf({ x: 500, y: 300 })).toEqual({ x: 300, y: 93 + 737 / 2 });

    // a banner above the view disappears: the view grows by 41 px at the top; no observer callback has run yet
    layout = { top: 52, height: 778 };
    expect(c.clientOf({ x: 500, y: 300 })).toEqual({ x: 300, y: 52 + 778 / 2 });
    expect(c.viewport().heightCss).toBe(778);
    expect(els.scene.height).toBe(778);
    c.stop();
  });
});
