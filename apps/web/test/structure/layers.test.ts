import { fixtureDoc } from '@hvm/domain/testing';
import { describe, expect, it } from 'vitest';
import { drawStructureHandles } from '../../src/editor/tools/selectStructure';
import { openingsLayer } from '../../src/plan2d/layers/openings';
import { suggestedOpeningsLayer } from '../../src/plan2d/layers/suggestedOpenings';
import { wallsLayer } from '../../src/plan2d/layers/walls';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, Layer, PlanRenderInput } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import { selectOpenings, selectWalls, setupStore } from './support';

type Call = [name: string, ...args: unknown[]];
function fakeCtx(): { ctx: Ctx2D; calls: Call[] } {
  const calls: Call[] = [];
  const target: Record<string, unknown> = { canvas: { width: 800, height: 600 } };
  const ctx = new Proxy(target, {
    get: (t, name: string) =>
      name in t
        ? t[name]
        : name === 'measureText'
          ? () => ({ width: 30 })
          : (...args: unknown[]) => calls.push([name, ...args]),
    set: (t, name: string, value) => {
      t[name] = value;
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, calls };
}

const vp = new Viewport({ cx: 200, cy: 150, zoom: 1 }, 800, 600, 1);
function draw(layer: Layer, input: PlanRenderInput) {
  const { ctx, calls } = fakeCtx();
  layer.draw({ ctx, vp, input, pxPerCssPx: 1 });
  const count = (name: string) => calls.filter((c) => c[0] === name).length;
  return { calls, count };
}
const inputOf = (doc = fixtureDoc.lRoom()) => selectPlanInput(setupStore(doc).getState());

describe('walls layer', () => {
  it('fills all wall pieces in ONE path (no seams at joins)', () => {
    const { count } = draw(wallsLayer, inputOf());
    expect(count('fill')).toBe(1);
    expect(count('beginPath')).toBe(1);
  });

  it('draws nothing for an empty plan, and tolerates walls without a solid (shorter than 1 cm)', () => {
    expect(draw(wallsLayer, inputOf(fixtureDoc.empty())).count('fill')).toBe(0);
    const doc = fixtureDoc.lRoom();
    doc.walls.tiny = { ...doc.walls.w1, id: 'tiny', a: { x: 900, y: 900 }, b: { x: 900.4, y: 900 } } as never;
    const input = inputOf(doc);
    expect(input.geometry.solids.tiny).toBeUndefined();
    expect(() => draw(wallsLayer, input)).not.toThrow();
    expect(() =>
      drawStructureHandles({
        ctx: fakeCtx().ctx,
        vp,
        input: { ...input, selection: { kind: 'structure', wallIds: ['tiny'], openingIds: [] } },
        pxPerCssPx: 1,
      }),
    ).not.toThrow();
  });
});

describe('openings layer (R-26)', () => {
  const strokes = (type: 'door' | 'window' | 'passage') => {
    const doc = fixtureDoc.lRoom();
    doc.openings.o = {
      ...fixtureDoc.withSuggestedOpenings().openings['c-door'],
      id: 'o',
      wallId: 'w1',
      offsetCm: 200,
      type,
    } as never;
    return draw(openingsLayer, inputOf(doc)).count('stroke');
  };

  it('a door is the jambs, the leaf and the swing arc; a window the jambs and the frame; a passage the jambs only', () => {
    expect(strokes('door')).toBe(3);
    expect(strokes('window')).toBe(2);
    expect(strokes('passage')).toBe(1);
  });

  it('suggested openings are not drawn by the openings layer', () => {
    const input = inputOf(fixtureDoc.withSuggestedOpenings());
    const confirmed = Object.values(input.doc.openings).filter((o) => o.status === 'confirmed').length;
    expect(confirmed).toBe(1);
    expect(draw(openingsLayer, input).count('stroke')).toBe(3); // the one confirmed door
  });
});

describe('suggestedOpenings layer (R-21)', () => {
  it('draws a dashed outline per suggestion, and nothing when the plan is exported (decor set)', () => {
    const input = inputOf(fixtureDoc.withSuggestedOpenings());
    const shown = draw(suggestedOpeningsLayer, input);
    expect(shown.count('stroke')).toBe(3);
    expect(shown.calls.some((c) => c[0] === 'setLineDash' && (c[1] as number[]).length > 0)).toBe(true);
    const exported = draw(suggestedOpeningsLayer, {
      ...input,
      decor: { labels: false, legend: false, title: null, scaleBar: false },
    });
    expect(exported.calls).toHaveLength(0);
  });
});

describe('structure handles', () => {
  it('draws a dot at both ends of a selected wall plus its length; at both ends of a selected opening plus its width', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectWalls(store, 'top');
    const walls = fakeCtx();
    drawStructureHandles({ ctx: walls.ctx, vp, input: selectPlanInput(store.getState()), pxPerCssPx: 1 });
    expect(walls.calls.filter((c) => c[0] === 'arc')).toHaveLength(2);
    expect(walls.calls.filter((c) => c[0] === 'fillText').map((c) => c[1])).toEqual(['900 cm']);

    selectOpenings(store, 'door-hall');
    const openings = fakeCtx();
    drawStructureHandles({ ctx: openings.ctx, vp, input: selectPlanInput(store.getState()), pxPerCssPx: 1 });
    expect(openings.calls.filter((c) => c[0] === 'arc')).toHaveLength(2);
    expect(openings.calls.filter((c) => c[0] === 'fillText').map((c) => c[1])).toEqual(['90 cm']);
  });
});
