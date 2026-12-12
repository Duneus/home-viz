import type { Warning } from '@hvm/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The wall-geometry and warning domain functions are stubs until WP-01 / WP-07; the selectors only need to wire them.
const domain = vi.hoisted(() => ({
  geometry: vi.fn((..._a: unknown[]) => ({ marker: 'geometry' })),
  warnings: vi.fn((..._a: unknown[]): unknown[] => []),
}));
vi.mock('@hvm/domain', async (orig) => ({
  ...(await orig<typeof import('@hvm/domain')>()),
  wallGeometryCached: domain.geometry,
  computeLayoutWarnings: domain.warnings,
  warningsByPlacement: (ws: readonly Warning[]) => {
    const m = new Map<string, Warning[]>();
    for (const w of ws) {
      m.set(w.placementId, [...(m.get(w.placementId) ?? []), w]);
      if (w.kind === 'item-item') m.set(w.otherId, [...(m.get(w.otherId) ?? []), w]);
    }
    return m;
  },
}));

import {
  selectActivePlacements,
  selectCalibration,
  selectCmPerPx,
  selectGeometry,
  selectRenderDoc,
  selectWarnings,
} from '../src/store/selectors';
import { addPlacement, L1, L2, makeStore, placement, setCalibration, setPose } from './support/stubOps';

beforeEach(() => {
  domain.geometry.mockClear();
  domain.warnings.mockReset();
  domain.warnings.mockReturnValue([]);
});

describe('selectors', () => {
  it('selectRenderDoc is the preview during a gesture and the committed doc otherwise', () => {
    const store = makeStore();
    const base = store.getState().doc;
    expect(selectRenderDoc(store.getState())).toBe(base);
    store.getState().beginGesture({ kind: 'item-drag', label: 'm', subjectIds: ['p1'] });
    store.getState().updateGesture(setPose('p1', 5, 5));
    const rendered = selectRenderDoc(store.getState());
    expect(rendered).not.toBe(base);
    expect(rendered.placements.p1?.xCm).toBe(5);
    store.getState().cancelGesture();
    expect(selectRenderDoc(store.getState())).toBe(base);
  });

  it('selectActivePlacements filters by the active layout, sorts by sortIndex and is memoized', () => {
    const store = makeStore();
    store.getState().execute('add', addPlacement(placement('p0', L1, 1, 1, -1)));
    const first = selectActivePlacements(store.getState());
    expect(first.map((p) => p.id)).toEqual(['p0', 'p1', 'p2']);
    expect(selectActivePlacements(store.getState())).toBe(first);
    store.getState().setActiveLayout(L2);
    expect(selectActivePlacements(store.getState()).map((p) => p.id)).toEqual(['p3']);
  });

  it('selectActivePlacements follows the gesture preview', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'item-drop', label: 'd', subjectIds: ['pn'] });
    store.getState().updateGesture(addPlacement(placement('pn', L1, 1, 1, 5)));
    expect(selectActivePlacements(store.getState()).map((p) => p.id)).toEqual(['p1', 'p2', 'pn']);
  });

  it('selectGeometry passes the render doc walls and openings and survives unrelated changes', () => {
    const store = makeStore();
    const g1 = selectGeometry(store.getState());
    store.getState().execute('pose', setPose('p1', 9, 9));
    expect(selectGeometry(store.getState())).toBe(g1);
    expect(domain.geometry).toHaveBeenCalledTimes(1);
    const d = store.getState().doc;
    expect(domain.geometry).toHaveBeenCalledWith(d.walls, d.openings);
  });

  it('selectCmPerPx and selectCalibration follow the calibration', () => {
    const store = makeStore();
    expect(selectCmPerPx(store.getState())).toBeNull();
    expect(selectCalibration(store.getState())).toBeNull();
    store.getState().execute('cal', setCalibration(250)); // 250 cm over 100 px
    expect(selectCmPerPx(store.getState())).toBe(2.5);
    expect(selectCalibration(store.getState())?.lengthCm).toBe(250);
  });

  describe('selectWarnings', () => {
    const w = (placementId: string, otherId: string, kind: Warning['kind'] = 'item-item'): Warning => ({
      kind,
      placementId,
      otherId,
      depthCm: 3,
    });

    it('computes the committed pass once per doc and layout', () => {
      domain.warnings.mockReturnValue([w('p1', 'p2')]);
      const store = makeStore();
      const m1 = selectWarnings(store.getState());
      expect([...m1.keys()].sort()).toEqual(['p1', 'p2']);
      expect(selectWarnings(store.getState())).toBe(m1);
      expect(domain.warnings).toHaveBeenCalledTimes(1);
      expect(domain.warnings.mock.calls[0]?.[1]).toBe(L1);
    });

    it('during an item gesture replaces the dragged items entries on both sides of a pair', () => {
      domain.warnings.mockReturnValue([w('p1', 'p2'), w('p3', 'wall1', 'item-wall')]);
      const store = makeStore();
      store.getState().beginGesture({ kind: 'item-drag', label: 'm', subjectIds: ['p1'] });
      store.getState().updateGesture(setPose('p1', 400, 400), { warnings: [w('p1', 'p9')] });
      const m = selectWarnings(store.getState());
      // p2 stops being red because p1 left it; p1 is now overlapping p9, mirrored on both
      expect(m.get('p2')?.some((x) => x.otherId === 'p1' || x.placementId === 'p1')).not.toBe(true);
      expect(m.get('p1')).toEqual([w('p1', 'p9')]);
      expect(m.get('p9')).toEqual([w('p1', 'p9')]);
      expect(m.get('p3')).toEqual([w('p3', 'wall1', 'item-wall')]); // unrelated entries stay
      expect(domain.warnings).toHaveBeenCalledTimes(1);
      store.getState().cancelGesture();
      expect(selectWarnings(store.getState()).get('p2')).toHaveLength(1);
    });

    it('ignores non-item gestures', () => {
      domain.warnings.mockReturnValue([w('p1', 'p2')]);
      const store = makeStore();
      store.getState().beginGesture({ kind: 'wall-endpoint', label: 'm', subjectIds: ['w1'] });
      expect(selectWarnings(store.getState()).get('p1')).toHaveLength(1);
    });
  });
});
