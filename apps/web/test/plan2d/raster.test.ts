import { describe, expect, it, vi } from 'vitest';
import { visibleGridSpacing } from '../../src/plan2d/layers/grid';
import { OVERVIEW_BELOW_ZOOM, rasterLayer } from '../../src/plan2d/layers/raster';
import { selectPlanInput } from '../../src/plan2d/planInput';
import { PlanRenderer } from '../../src/plan2d/renderer';
import type { Ctx2D, PlanRenderInput } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import type { RasterHandle } from '../../src/store/store';
import { fitMaxSide, tileGrid, transferListOf } from '../../src/workers/rasterLoad';
import { makeStore } from '../support/stubOps';

type Call = [name: string, ...args: unknown[]];
function fakeCtx(): { ctx: Ctx2D; calls: Call[] } {
  const calls: Call[] = [];
  const target: Record<string, unknown> = { canvas: { width: 800, height: 600 } };
  const ctx = new Proxy(target, {
    get: (t, name: string) => (name in t ? t[name] : (...args: unknown[]) => calls.push([name, ...args])),
    set: (t, name: string, value) => {
      t[name] = value;
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, calls };
}
const bitmap = (width: number, height: number) => ({ width, height, close: vi.fn() }) as unknown as ImageBitmap;

const baseInput = (over: Partial<PlanRenderInput> = {}): PlanRenderInput => ({
  ...selectPlanInput(makeStore().getState()),
  planOpacity: 1,
  planHidden: false,
  ...over,
});

const single = (): RasterHandle => ({
  widthPx: 8000,
  heightPx: 6000,
  full: { kind: 'single', bitmap: bitmap(8000, 6000) },
  overview: { bitmap: bitmap(2048, 1536), scale: 0.256 },
  texture: { bitmap: bitmap(4096, 3072), scale: 0.512 },
});

function drawRaster(input: PlanRenderInput, vp: Viewport) {
  const { ctx, calls } = fakeCtx();
  rasterLayer.draw({ ctx, vp, input, pxPerCssPx: 1 });
  return { calls: calls.filter((c) => c[0] === 'drawImage'), ctx };
}

describe('raster layer', () => {
  it('draws only the visible source rectangle of the full bitmap at zoom >= 0.25', () => {
    const raster = single();
    const vp = new Viewport({ cx: 4000, cy: 3000, zoom: 1 }, 800, 600, 1);
    const { calls } = drawRaster(baseInput({ raster }), vp);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([
      'drawImage',
      raster.full.kind === 'single' && raster.full.bitmap,
      3600,
      2700,
      800,
      600,
      0,
      0,
      800,
      600,
    ]);
  });

  it('clips the source rectangle to the raster and moves the destination', () => {
    const vp = new Viewport({ cx: 100, cy: 100, zoom: 2 }, 800, 600, 1);
    const { calls } = drawRaster(baseInput({ raster: single() }), vp);
    const [, , sx, sy, sw, sh, dx, dy, dw, dh] = calls[0] as number[];
    expect([sx, sy]).toEqual([0, 0]);
    expect([sw, sh]).toEqual([300, 250]); // 100 + 400/2 and 100 + 300/2
    expect([dx, dy]).toEqual([200, 100]); // raster (0,0) sits at (800/2 - 100*2, 600/2 - 100*2)
    expect([dw, dh]).toEqual([600, 500]);
  });

  it('draws the overview below the zoom threshold, stretched over the whole raster', () => {
    const raster = single();
    const vp = new Viewport({ cx: 4000, cy: 3000, zoom: 0.1 }, 800, 600, 1);
    expect(0.1).toBeLessThan(OVERVIEW_BELOW_ZOOM);
    const { calls } = drawRaster(baseInput({ raster }), vp);
    expect(calls[0]).toEqual(['drawImage', raster.overview.bitmap, 0, 0, 2048, 1536, 0, 0, 800, 600]);
  });

  it('draws tiles: only those that are visible, each from its own coordinates', () => {
    const tiles = [
      { col: 0, row: 0, bitmap: bitmap(2048, 2048) },
      { col: 1, row: 0, bitmap: bitmap(2048, 2048) },
      { col: 3, row: 2, bitmap: bitmap(1904, 1904) },
    ];
    const raster: RasterHandle = { ...single(), full: { kind: 'tiles', tileSize: 2048, tiles } };
    const vp = new Viewport({ cx: 2048, cy: 1000, zoom: 1 }, 800, 600, 1);
    const { calls } = drawRaster(baseInput({ raster }), vp);
    expect(calls.map((c) => c[1])).toEqual([tiles[0]?.bitmap, tiles[1]?.bitmap]);
    // The left tile shows its right-hand part: source x 1648..2048, destination x 0..400.
    expect(calls[0]?.slice(2)).toEqual([1648, 700, 400, 600, 0, 0, 400, 600]);
    expect(calls[1]?.slice(2)).toEqual([0, 700, 400, 600, 400, 0, 400, 600]);
  });

  it('applies the plan opacity and draws nothing when the plan is hidden', () => {
    const vp = new Viewport({ cx: 4000, cy: 3000, zoom: 1 }, 800, 600, 1);
    const shown = drawRaster(baseInput({ raster: single(), planOpacity: 0.5 }), vp);
    expect((shown.ctx as unknown as { globalAlpha: number }).globalAlpha).toBe(0.5);
    expect(drawRaster(baseInput({ raster: single(), planHidden: true }), vp).calls).toHaveLength(0);
  });

  it('draws the hatched placeholder for a missing plan file', () => {
    const vp = new Viewport({ cx: 500, cy: 400, zoom: 1 }, 800, 600, 1);
    const { ctx, calls } = fakeCtx();
    rasterLayer.draw({
      ctx,
      vp,
      input: baseInput({ raster: null, rasterPlaceholder: { widthPx: 1000, heightPx: 800 } }),
      pxPerCssPx: 1,
    });
    expect(calls.some((c) => c[0] === 'fillText' && c[1] === 'Plan file missing')).toBe(true);
    expect(calls.some((c) => c[0] === 'drawImage')).toBe(false);
  });
});

describe('PlanRenderer', () => {
  it('paints the raster surface and the scene surface separately, in layer order', () => {
    const raster = fakeCtx();
    const scene = fakeCtx();
    const vp = new Viewport({ cx: 100, cy: 100, zoom: 1 }, 800, 600, 1);
    const renderer = new PlanRenderer(vp);
    renderer.paint(baseInput({ raster: single() }), 'raster', { raster: raster.ctx, scene: scene.ctx }, 2);
    expect(raster.calls.some((c) => c[0] === 'drawImage')).toBe(true);
    expect(scene.calls).toEqual([]);
    expect(raster.calls[0]).toEqual(['setTransform', 1, 0, 0, 1, 0, 0]);
    expect(raster.calls.some((c) => c[0] === 'setTransform' && c[1] === 2 && c[4] === 2)).toBe(true);

    renderer.paint(baseInput(), 'scene', { raster: raster.ctx, scene: scene.ctx }, 1);
    expect(scene.calls.some((c) => c[0] === 'clearRect')).toBe(true);
  });

  it('survives a layer that throws, reporting it once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ctx } = fakeCtx();
    const renderer = new PlanRenderer(new Viewport({ cx: 0, cy: 0, zoom: 1 }, 10, 10, 1));
    const bad = {
      id: 'bad',
      target: 'scene' as const,
      draw() {
        throw new Error('nope');
      },
    };
    (renderer as unknown as { layers: unknown[] }).layers = [bad];
    const input = baseInput();
    renderer.paint(input, 'scene', { raster: ctx, scene: ctx });
    renderer.paint(input, 'scene', { raster: ctx, scene: ctx });
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe('grid', () => {
  it('multiplies the spacing until lines are at least 10 px apart', () => {
    expect(visibleGridSpacing(5, 4)).toBe(5);
    expect(visibleGridSpacing(5, 1)).toBe(25);
    expect(visibleGridSpacing(5, 0.05)).toBe(625);
  });
});

describe('raster worker helpers', () => {
  it('fitMaxSide shrinks but never enlarges', () => {
    expect(fitMaxSide(8000, 6000, 2048)).toEqual({ width: 2048, height: 1536, scale: 0.256 });
    expect(fitMaxSide(1000, 500, 2048)).toEqual({ width: 1000, height: 500, scale: 1 });
    expect(fitMaxSide(8000, 6000, 4096).scale).toBeCloseTo(0.512);
  });

  it('tileGrid covers the raster exactly, with smaller edge tiles', () => {
    const tiles = tileGrid(5000, 4100, 2048);
    expect(tiles).toHaveLength(3 * 3);
    const area = tiles.reduce((sum, t) => sum + t.sw * t.sh, 0);
    expect(area).toBe(5000 * 4100);
    expect(tiles.at(-1)).toEqual({ col: 2, row: 2, sx: 4096, sy: 4096, sw: 904, sh: 4 });
  });

  it('transferListOf lists every bitmap of a loaded reply', () => {
    const r = single();
    const list = transferListOf({
      type: 'loaded',
      reqId: 1,
      widthPx: r.widthPx,
      heightPx: r.heightPx,
      full: r.full,
      overview: r.overview,
      texture: r.texture,
    });
    expect(list).toHaveLength(3);
    expect(transferListOf({ type: 'error', reqId: 1, code: 'fetch-failed', message: 'x' })).toEqual([]);
  });
});
