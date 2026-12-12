import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportItemsCsv } from '../../src/export/csv';
import { MAX_PNG2D_SIDE_PX, png2dSize } from '../../src/export/png2dOptions';
import { decorLayout, exportBounds, exportDecorLayer } from '../../src/plan2d/layers/exportDecor';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, PlanRenderInput, RenderContext } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import { makeStore, setPose } from '../support/stubOps';

const downloads = vi.hoisted(() => [] as { blob: Blob; name: string }[]);
vi.mock('../../src/export/download', () => ({
  downloadBlob: (blob: Blob, name: string) => downloads.push({ blob, name }),
}));

beforeEach(() => {
  downloads.length = 0;
});

function recorder() {
  const texts: string[] = [];
  const state = { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '' };
  const ctx = new Proxy(state as unknown as Ctx2D, {
    get(target, prop: string) {
      if (prop in target) return (target as unknown as Record<string, unknown>)[prop];
      if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
      return (...args: unknown[]) => {
        if (prop === 'fillText') texts.push(String(args[0]));
      };
    },
    set(target, prop: string, value) {
      (target as unknown as Record<string, unknown>)[prop] = value;
      return true;
    },
  });
  return { ctx, texts };
}

const withDecor = (
  store: ReturnType<typeof makeStore>,
  decor: NonNullable<PlanRenderInput['decor']>,
): PlanRenderInput => ({ ...selectPlanInput(store.getState()), decor });

describe('png2dSize (R-63)', () => {
  it('is the layout at the asked px per cm', () => {
    expect(png2dSize(500, 300, 2)).toEqual({ width: 1000, height: 600, effectivePxPerCm: 2, capped: false });
  });

  it('caps the longest side at 8000 px and says so', () => {
    const size = png2dSize(3000, 1000, 4);
    expect(size.width).toBe(MAX_PNG2D_SIDE_PX);
    expect(size.height).toBeCloseTo(MAX_PNG2D_SIDE_PX / 3, -1);
    expect(size.capped).toBe(true);
    expect(size.effectivePxPerCm).toBeCloseTo(8000 / 3000, 9);
  });
});

describe('export layout and decoration', () => {
  it('bounds are walls and items plus 50 cm', () => {
    const store = makeStore();
    const { min, max } = exportBounds(selectPlanInput(store.getState()));
    // the walls run along x 0..300 and y 0..300, 12 cm thick; the items stay inside
    expect(min.x).toBeLessThanOrEqual(-50);
    expect(min.y).toBeLessThanOrEqual(-50);
    expect(max.x).toBeGreaterThanOrEqual(350);
    expect(max.y).toBeGreaterThanOrEqual(350);
    expect(max.x).toBeLessThan(370);
  });

  it('the legend adds a column beside the plan; without it the picture is narrower', () => {
    const store = makeStore();
    const { ctx } = recorder();
    const plain = decorLayout(ctx, withDecor(store, { labels: true, legend: false, title: 't', scaleBar: true }));
    const legend = decorLayout(ctx, withDecor(store, { labels: true, legend: true, title: 't', scaleBar: true }));
    expect(plain.legend).toBeNull();
    expect(legend.legend?.entries.map((e) => e.n)).toEqual([1, 2]);
    expect(legend.width).toBeGreaterThan(plain.width);
    expect(legend.height).toBeGreaterThanOrEqual(plain.height);
  });

  it('draws the title, the scale bar label and the numbered legend; the numbers match the CSV order', () => {
    const store = makeStore();
    const r = recorder();
    const input = withDecor(store, { labels: true, legend: true, title: 'Flat — Layout 1', scaleBar: true });
    const layout = decorLayout(r.ctx, input);
    const rc: RenderContext = {
      ctx: r.ctx,
      vp: new Viewport({ cx: 150, cy: 150, zoom: 1 }, layout.width, layout.height, 1),
      input,
      pxPerCssPx: 1,
    };
    exportDecorLayer.draw(rc);
    expect(r.texts).toContain('Flat — Layout 1');
    expect(r.texts).toContain('1 m');
    expect(r.texts).toContain('Box p1  80 × 60');
    expect(r.texts).toContain('Box p2  80 × 60');
    expect(r.texts.filter((t) => t === '1' || t === '2').length).toBeGreaterThanOrEqual(4); // badges and legend rows
  });

  it('draws nothing in the editor (no decor)', () => {
    const store = makeStore();
    const r = recorder();
    const input = selectPlanInput(store.getState());
    exportDecorLayer.draw({
      ctx: r.ctx,
      vp: new Viewport({ cx: 0, cy: 0, zoom: 1 }, 100, 100, 1),
      input,
      pxPerCssPx: 1,
    });
    expect(r.texts).toEqual([]);
  });
});

describe('item list CSV (R-65, R-66)', () => {
  it('downloads <project>-<layout>-items-YYYYMMDD.csv with BOM, header, warnings and the legend numbers', async () => {
    const store = makeStore();
    store.getState().execute('Overlap', setPose('p2', 130, 100));
    await exportItemsCsv({ store, projectName: 'My Flat' });
    expect(downloads).toHaveLength(1);
    const { blob, name } = downloads[0] as (typeof downloads)[number];
    expect(name).toMatch(/^my-flat-layout-1-items-\d{8}\.csv$/);
    expect(blob.type).toBe('text/csv;charset=utf-8');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = (await blob.text()).replace(/^﻿/, '').split('\r\n');
    expect(lines[0]).toBe(
      'layout,#,name,type,source,width_cm,depth_cm,height_cm,elevation_cm,x_cm,y_cm,rotation_deg,color,warnings,notes',
    );
    expect(lines[1]).toBe('Layout 1,1,Box p1,box,box,80,60,50,0,100,100,0,#aabbcc,overlaps #2 Box p2,');
    expect(lines[2]).toBe('Layout 1,2,Box p2,box,box,80,60,50,0,130,100,0,#aabbcc,overlaps #1 Box p1,');
    expect(lines[3]).toBe('');
  });

  it('exports only the layout shown', async () => {
    const store = makeStore();
    await exportItemsCsv({ store, projectName: 'x' });
    const text = await (downloads[0] as (typeof downloads)[number]).blob.text();
    expect(text).not.toContain('Box p3');
  });
});
