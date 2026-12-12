import { computeLayoutWarnings, diffLayouts, type Placement } from '@hvm/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { changeLines, summarize } from '../../src/compare/summary';
import { diffLayer, diffMarkers, setCompareLayouts } from '../../src/plan2d/layers/diff';
import { selectPlanInput } from '../../src/plan2d/planInput';
import { Viewport } from '../../src/plan2d/viewport';
import { selectGeometry } from '../../src/store/selectors';
import { baseDoc, L1, L2, makeStore, placement } from '../support/stubOps';

const item = (id: string, layoutId: string, lineage: string, x: number, y: number, sortIndex = 0): Placement => ({
  ...placement(id, layoutId, x, y, sortIndex),
  lineageId: lineage,
});

const sample = () => {
  const a = [item('a1', L1, 'sofa', 100, 100), item('a2', L1, 'lamp', 300, 300, 1), item('a3', L1, 'tv', 50, 50, 2)];
  const b = [item('b1', L2, 'sofa', 140, 100), item('b2', L2, 'tv', 50, 50, 2), item('b3', L2, 'rug', 400, 100, 3)];
  return diffLayouts(a, b);
};

afterEach(() => setCompareLayouts(null));

describe('diff markers (R-60)', () => {
  it('pane A marks what is only in A and the changes, with the pose of B as ghost; pane B the mirror image', () => {
    const diff = sample();
    const a = diffMarkers(diff, 'a');
    expect(a.map((m) => [m.placement.id, m.kind, m.other?.id])).toEqual([
      ['a2', 'removed', undefined],
      ['a1', 'changed', 'b1'],
    ]);
    const b = diffMarkers(diff, 'b');
    expect(b.map((m) => [m.placement.id, m.kind, m.other?.id])).toEqual([
      ['b3', 'added', undefined],
      ['b1', 'changed', 'a1'],
    ]);
  });

  it('describes every change in words', () => {
    const lines = changeLines(sample());
    expect(lines.map((l) => [l.kind, l.name, l.text])).toEqual([
      ['removed', 'Box a2', 'only in A'],
      ['added', 'Box b3', 'only in B'],
      ['changed', 'Box b1', 'moved 40 cm'],
    ]);
    const rotated = diffLayouts(
      [{ ...item('a', L1, 'x', 0, 0), rotationDeg: 350 }],
      [{ ...item('b', L2, 'x', 0, 0), rotationDeg: 20, widthCm: 90 }],
    );
    expect(changeLines(rotated)[0]?.text).toBe('rotated 30°, resized');
    expect(changeLines(diffLayouts([], []))).toEqual([]);
  });
});

describe('compare summary', () => {
  it('counts items and uses the full warning pass per layout', () => {
    const doc = baseDoc();
    doc.placements.p4 = placement('p4', L1, 110, 100, 2); // overlaps p1, in layout 1 only
    const store = makeStore(doc);
    const geometry = selectGeometry(store.getState());
    const stats = summarize(doc, L1, L2, (id) => computeLayoutWarnings(doc, id, geometry));
    expect(stats.a).toMatchObject({ name: 'Layout 1', items: 3 });
    expect(stats.a.warnings).toBeGreaterThanOrEqual(1);
    expect(stats.b).toEqual({ name: 'Layout 2', items: 1, warnings: 0 });
    expect(stats.diff.onlyA).toHaveLength(3);
  });

  it('reports a failing warning pass as unknown instead of throwing', () => {
    const stats = summarize(baseDoc(), L1, L2, () => {
      throw new Error('boom');
    });
    expect(stats.a.warnings).toBeNull();
    expect(stats.a.items).toBe(2);
  });
});

describe('diff layer', () => {
  const strokes = (layoutId: string): number => {
    const store = makeStore();
    const input = selectPlanInput(store.getState(), layoutId);
    let count = 0;
    const ctx = new Proxy(
      {},
      {
        get: (_t, prop) => (prop === 'stroke' ? () => count++ : () => undefined),
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const vp = new Viewport({ cx: 100, cy: 100, zoom: 1 }, 400, 300, 1);
    diffLayer.draw({ ctx, vp, input, pxPerCssPx: 1 });
    return count;
  };

  it('draws nothing outside compare mode', () => {
    expect(strokes(L1)).toBe(0);
  });

  it('draws only for the layouts being compared', () => {
    setCompareLayouts({ a: L1, b: L2 });
    expect(strokes(L1)).toBeGreaterThan(0);
    expect(strokes(L2)).toBeGreaterThan(0);
    setCompareLayouts({ a: L1, b: 'other' });
    expect(strokes(L2)).toBe(0);
  });
});
