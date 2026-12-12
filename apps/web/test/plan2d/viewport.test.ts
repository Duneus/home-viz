import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyWheel, MAX_ZOOM, MIN_ZOOM, Viewport, wheelZoomFactor } from '../../src/plan2d/viewport';

const vp = (cx = 100, cy = 50, zoom = 1, cmPerPx = 1, w = 800, h = 600) =>
  new Viewport({ cx, cy, zoom }, w, h, cmPerPx);

describe('Viewport', () => {
  it('puts the camera centre in the middle of the view', () => {
    expect(vp(100, 50, 2, 0.5).worldToScreen({ x: 50, y: 25 })).toEqual({ x: 400, y: 300 });
  });

  it('screenToWorld inverts worldToScreen', () => {
    fc.assert(
      fc.property(
        fc.record({
          x: fc.double({ min: -5e4, max: 5e4, noNaN: true }),
          y: fc.double({ min: -5e4, max: 5e4, noNaN: true }),
        }),
        fc.double({ min: MIN_ZOOM, max: MAX_ZOOM, noNaN: true }),
        fc.double({ min: 0.05, max: 5, noNaN: true }),
        (p, zoom, cmPerPx) => {
          const v = vp(123, -45, zoom, cmPerPx);
          const back = v.screenToWorld(v.worldToScreen(p));
          expect(back.x).toBeCloseTo(p.x, 4);
          expect(back.y).toBeCloseTo(p.y, 4);
        },
      ),
    );
  });

  it('reports the world size of a screen px', () => {
    expect(vp(0, 0, 4, 2).cmPerScreenPx()).toBe(0.5);
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const v = vp(300, 200, 1.5, 0.8);
    const cursor = { x: 123, y: 456 };
    const before = v.screenToWorld(cursor);
    const zoomed = new Viewport(v.zoomAt(cursor, 1.7), 800, 600, 0.8);
    const after = zoomed.screenToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(zoomed.cam.zoom).toBeCloseTo(1.5 * 1.7);
  });

  it('clamps zoom to 5 %..2000 % (R-28)', () => {
    expect(vp().zoomAt({ x: 0, y: 0 }, 1e6).zoom).toBe(MAX_ZOOM);
    expect(vp().zoomAt({ x: 0, y: 0 }, 1e-6).zoom).toBe(MIN_ZOOM);
    expect(MIN_ZOOM).toBe(0.05);
    expect(MAX_ZOOM).toBe(20);
  });

  it('pans the content with the pointer', () => {
    const v = vp(100, 50, 2);
    const panned = new Viewport(v.panBy(40, -20), 800, 600, 1);
    const p = { x: 70, y: 70 };
    const a = v.worldToScreen(p);
    const b = panned.worldToScreen(p);
    expect(b.x - a.x).toBeCloseTo(40);
    expect(b.y - a.y).toBeCloseTo(-20);
  });

  it('fit shows the bounds completely, centred, with the margin', () => {
    const v = vp(0, 0, 1, 2, 800, 600);
    const cam = v.fit({ min: { x: 0, y: 0 }, max: { x: 1000, y: 500 } }, 20);
    const fitted = new Viewport(cam, 800, 600, 2);
    const a = fitted.worldToScreen({ x: 0, y: 0 });
    const b = fitted.worldToScreen({ x: 1000, y: 500 });
    expect(a.x).toBeGreaterThanOrEqual(20 - 1e-6);
    expect(b.x).toBeLessThanOrEqual(780 + 1e-6);
    expect(a.y).toBeGreaterThanOrEqual(20 - 1e-6);
    expect(b.y).toBeLessThanOrEqual(580 + 1e-6);
    expect((a.x + b.x) / 2).toBeCloseTo(400);
    expect((a.y + b.y) / 2).toBeCloseTo(300);
  });

  it('fit clamps the zoom for tiny and huge content', () => {
    const v = vp();
    expect(v.fit({ min: { x: 0, y: 0 }, max: { x: 1e-3, y: 1e-3 } }, 10).zoom).toBe(MAX_ZOOM);
    expect(v.fit({ min: { x: 0, y: 0 }, max: { x: 1e7, y: 1e7 } }, 10).zoom).toBe(MIN_ZOOM);
  });

  it('applyWorldTransform maps world cm to device px', () => {
    const calls: number[][] = [];
    const v = vp(0, 0, 2, 1, 100, 100);
    v.applyWorldTransform({ setTransform: (...a) => calls.push(a) }, 2);
    expect(calls[0]).toEqual([4, 0, 0, 4, 100, 100]);
  });
});

describe('classifyWheel', () => {
  const wheel = (o: Partial<Parameters<typeof classifyWheel>[0]>) =>
    classifyWheel({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...o });

  it('pinch (ctrl+wheel) zooms', () => expect(wheel({ ctrlKey: true, deltaY: 2.5 })).toBe('zoom'));
  it('a mouse wheel notch zooms', () => expect(wheel({ deltaY: 100 })).toBe('zoom'));
  it('line-based wheels (Firefox) zoom', () => expect(wheel({ deltaMode: 1, deltaY: 3 })).toBe('zoom'));
  it('two-finger scroll pans', () => {
    expect(wheel({ deltaX: 3, deltaY: 12.5 })).toBe('pan');
    expect(wheel({ deltaY: 7 })).toBe('pan');
    expect(wheel({ deltaX: 5, deltaY: 120 })).toBe('pan');
  });
});

describe('wheelZoomFactor', () => {
  it('zooms in for negative deltaY and out for positive', () => {
    expect(wheelZoomFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeGreaterThan(1);
    expect(wheelZoomFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false })).toBeLessThan(1);
  });
  it('bounds the step of one event', () => {
    expect(wheelZoomFactor({ deltaY: 1e6, deltaMode: 0, ctrlKey: true })).toBeGreaterThan(0.04);
  });
});
