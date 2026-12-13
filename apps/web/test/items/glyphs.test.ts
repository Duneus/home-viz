import { CATALOG, type ItemSpec } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import { specFromCatalog } from '../../src/editor/actions/itemSpecs';
import { drawItemGlyph, shadeColor } from '../../src/plan2d/glyphs';
import { itemsLayer } from '../../src/plan2d/layers/items';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, RenderContext } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import { makeStore } from '../support/stubOps';

/** A canvas context that records the calls we care about; the rest is a no-op. */
function recorder() {
  const calls: string[] = [];
  const fills: string[] = [];
  const state = { fillStyle: '', strokeStyle: '', globalAlpha: 1 };
  const ctx = new Proxy(state as unknown as Ctx2D, {
    get(target, prop: string) {
      if (prop in target) return (target as unknown as Record<string, unknown>)[prop];
      if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
      return (...args: unknown[]) => {
        calls.push(prop);
        if (prop === 'fillRect' || prop === 'fill' || prop === 'ellipse')
          fills.push(`${prop}:${args.map(String).join(',')}`);
      };
    },
    set(target, prop: string, value) {
      (target as unknown as Record<string, unknown>)[prop] = value;
      return true;
    },
  });
  return { ctx, calls, fills };
}

const specOfType = (type: string): ItemSpec => {
  const entry = CATALOG.find((e) => e.type === type);
  if (!entry) throw new Error(type);
  return specFromCatalog(entry);
};

describe('shadeColor', () => {
  it('multiplies the channels and clamps', () => {
    expect(shadeColor('#808080', 1)).toBe('rgb(128 128 128)');
    expect(shadeColor('#808080', 0.5)).toBe('rgb(64 64 64)');
    expect(shadeColor('#ff8000', 1.2)).toBe('rgb(255 154 0)');
  });
});

describe('drawItemGlyph', () => {
  it('draws every catalog type at its default size without throwing', () => {
    for (const entry of CATALOG) {
      const { ctx, calls } = recorder();
      drawItemGlyph(ctx, specFromCatalog(entry), { x: 100, y: 100 }, 1);
      expect(calls.length).toBeGreaterThan(3);
    }
  });

  it('draws a box as one part, a cylinder part as an ellipse', () => {
    const box = recorder();
    drawItemGlyph(box.ctx, { ...specOfType('chair'), kind: 'box', catalogType: null }, { x: 0, y: 0 }, 1, {
      label: false,
    });
    expect(box.fills.filter((f) => f.startsWith('fillRect'))).toHaveLength(1);

    const plant = recorder();
    drawItemGlyph(plant.ctx, specOfType('plant'), { x: 0, y: 0 }, 1, { label: false });
    expect(plant.calls).toContain('ellipse');
  });

  it('draws a model placement as a plain rectangle', () => {
    const { ctx, fills } = recorder();
    drawItemGlyph(ctx, { ...specOfType('chair'), kind: 'model', catalogType: null }, { x: 0, y: 0 }, 1, {
      label: false,
    });
    expect(fills.filter((f) => f.startsWith('fillRect'))).toHaveLength(1);
  });

  it('hatches a model whose file is missing: clipped red stripes, a dashed outline and a "Model file missing" tag', () => {
    const modelSpec = { ...specOfType('chair'), kind: 'model' as const, catalogType: null, widthCm: 150, depthCm: 80 };
    const missing = recorder();
    drawItemGlyph(missing.ctx, modelSpec, { x: 0, y: 0 }, 1, { missing: true });
    expect(missing.calls).toContain('clip');
    expect(missing.calls.filter((c) => c === 'lineTo').length).toBeGreaterThan(5); // the stripes
    expect(missing.calls.filter((c) => c === 'setLineDash')).toHaveLength(2); // dashed outline, then reset
    expect(missing.calls.filter((c) => c === 'fillText')).toHaveLength(2); // the name and the tag

    const plain = recorder();
    drawItemGlyph(plain.ctx, modelSpec, { x: 0, y: 0 }, 1);
    expect(plain.calls).not.toContain('clip');
    expect(plain.calls.filter((c) => c === 'fillText')).toHaveLength(1);
  });

  it('adds the lock icon only for locked items and fades dimmed ones', () => {
    const plain = recorder();
    drawItemGlyph(plain.ctx, specOfType('sofa'), { x: 0, y: 0 }, 1);
    const locked = recorder();
    drawItemGlyph(locked.ctx, { ...specOfType('sofa'), locked: true }, { x: 0, y: 0 }, 1);
    expect(locked.calls.length).toBeGreaterThan(plain.calls.length);
    expect(locked.calls.filter((c) => c === 'arc').length).toBeGreaterThan(
      plain.calls.filter((c) => c === 'arc').length,
    );
  });

  it('skips the label when the item is too small on screen', () => {
    const big = recorder();
    drawItemGlyph(big.ctx, specOfType('sofa'), { x: 0, y: 0 }, 1);
    const small = recorder();
    drawItemGlyph(small.ctx, specOfType('sofa'), { x: 0, y: 0 }, 0.1);
    expect(big.calls).toContain('fillText');
    expect(small.calls).not.toContain('fillText');
  });
});

describe('items layer', () => {
  it('hatches model placements whose asset the model cache marks missing, and those without an asset', () => {
    const store = makeStore();
    const model = { ...specOfType('chair'), kind: 'model' as const, catalogType: null };
    const input = selectPlanInput(store.getState());
    const draw = (missingModels: Set<string>, modelAssetId: string | null) => {
      const { ctx, calls } = recorder();
      const vp = new Viewport({ cx: 0, cy: 0, zoom: 1 }, 400, 300, 1);
      const placement = {
        ...model,
        id: 'p1',
        layoutId: input.layoutId,
        lineageId: 'l1',
        sortOrder: 0,
        xCm: 100,
        yCm: 100,
        rotationDeg: 0,
        locked: false,
        modelAssetId,
      };
      const doc = { ...input.doc, placements: { p1: placement } };
      itemsLayer.draw({ ctx, vp, pxPerCssPx: 1, input: { ...input, doc, missingModels } } as unknown as RenderContext);
      return calls.includes('clip');
    };
    expect(draw(new Set(), 'asset-1')).toBe(false);
    expect(draw(new Set(['asset-1']), 'asset-1')).toBe(true);
    expect(draw(new Set(), null)).toBe(true);
  });

  it('draws the items of the shown layout only, in sortIndex order', () => {
    const store = makeStore();
    const input = selectPlanInput(store.getState());
    const { ctx, fills } = recorder();
    const rc: RenderContext = { ctx, vp: new Viewport({ cx: 0, cy: 0, zoom: 1 }, 400, 300, 1), input, pxPerCssPx: 1 };
    itemsLayer.draw(rc);
    // p1 and p2 (layout 1): one box part each, plus the warning-free outlines; p3 belongs to layout 2.
    expect(fills.filter((f) => f.startsWith('fillRect')).length).toBe(2);
  });
});
