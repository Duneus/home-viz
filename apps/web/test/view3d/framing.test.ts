import { createDefaultDoc } from '@hvm/domain';
import type { PlanFileDto } from '@hvm/shared';
import { describe, expect, it } from 'vitest';
import { selectFramingBounds, selectSceneBounds } from '../../src/view3d/sceneSelectors';
import { makeStore, wall } from '../support/stubOps';

const PLAN: PlanFileDto = {
  id: 'plan-1',
  originalName: 'plan.png',
  mime: 'image/png',
  sizeBytes: 1,
  originalUrl: '/o',
  rasterUrl: '/r',
  widthPx: 1000,
  heightPx: 800,
  originalWidthPx: 1000,
  originalHeightPx: 800,
  pdfPageCount: null,
  downscaled: false,
};

/** Scale 2 cm per raster px. */
const emptyStore = () => makeStore(createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' }));

const CALIBRATION = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 200 };

describe('selectFramingBounds', () => {
  it('frames the plan picture while the scene is empty (instead of a 6 x 4 m box at the origin)', () => {
    const store = emptyStore();
    store.getState().setPlan(PLAN);
    store.setState((s) => ({ doc: { ...s.doc, calibration: CALIBRATION } }));
    expect(selectFramingBounds(store.getState())).toEqual({ min: [0, 0, 0], max: [20, 0.5, 16] });
  });

  it('frames the walls alone once there are any: an item far outside them does not widen the view', () => {
    const store = makeStore();
    store.getState().setPlan(PLAN);
    store.setState((s) => ({
      doc: {
        ...s.doc,
        calibration: CALIBRATION,
        walls: { w1: wall('w1', 100, 100, 500, 100) },
      },
    }));
    const walls = selectFramingBounds(store.getState());
    expect(walls.max[0]).toBeLessThan(6);
    expect(walls.max[2]).toBeLessThan(2);
  });

  it('frames the items when there are no walls', () => {
    const store = makeStore();
    store.getState().setPlan(PLAN);
    store.setState((s) => ({ doc: { ...s.doc, calibration: CALIBRATION, walls: {} } }));
    const items = selectFramingBounds(store.getState());
    expect(items).toEqual(selectSceneBounds(store.getState()));
    expect(items.max[0]).toBeLessThan(3); // two small boxes near the origin, not the 20 x 16 m plan sheet
  });

  it('falls back to the scene bounds without a plan or a scale', () => {
    const store = emptyStore();
    expect(selectFramingBounds(store.getState())).toEqual(selectSceneBounds(store.getState()));
    store.getState().setPlan(PLAN);
    expect(selectFramingBounds(store.getState())).toEqual(selectSceneBounds(store.getState()));
  });
});
