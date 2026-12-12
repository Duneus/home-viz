import { CATALOG, type ItemSpec } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import {
  decodeItemDrag,
  encodeItemDrag,
  ITEM_DRAG_MIME,
  specFromCatalog,
  specOf,
} from '../../src/editor/actions/itemSpecs';
import { placeSpec, viewCentre } from '../../src/editor/actions/placeItem';
import { dropRefusal, handlePlanDrop } from '../../src/plan2d/dropItem';
import { Viewport } from '../../src/plan2d/viewport';
import { floorPointOfRay, handleSceneDrop } from '../../src/view3d/interaction/dropItem';
import { makeStore } from '../support/stubOps';

const CAL = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 };
const calibrated = () => {
  const store = makeStore();
  store.getState().execute('Calibrate', (d) => {
    d.calibration = CAL;
  });
  return store;
};
const bed = specFromCatalog(CATALOG[0] as (typeof CATALOG)[number]);
const layoutItems = (store: ReturnType<typeof makeStore>) =>
  Object.values(store.getState().doc.placements).filter((p) => p.layoutId === 'layout-1');

describe('specFromCatalog / specOf', () => {
  it('turns every catalog entry into its R-30 default spec', () => {
    for (const entry of CATALOG) {
      const spec = specFromCatalog(entry);
      expect(spec.kind).toBe('catalog');
      expect(spec.catalogType).toBe(entry.type);
      expect([spec.widthCm, spec.depthCm, spec.heightCm]).toEqual([
        entry.defaults.widthCm,
        entry.defaults.depthCm,
        entry.defaults.heightCm,
      ]);
      expect(spec.collides).toBe(entry.collides);
    }
  });

  it('specOf copies the spec fields only (a snapshot, R-34)', () => {
    const copy = specOf({ ...bed, id: 'x', createdAt: 'now', updatedAt: 'now' } as ItemSpec);
    expect(Object.keys(copy).sort()).toEqual(Object.keys(bed).sort());
  });
});

describe('item drag payload', () => {
  const transfer = (data: string | undefined) => ({
    getData: (t: string) => (t === ITEM_DRAG_MIME ? (data ?? '') : ''),
  });

  it('round-trips a spec and the library id', () => {
    const decoded = decodeItemDrag(transfer(encodeItemDrag({ spec: bed, libraryItemId: 'lib-1' })));
    expect(decoded).toEqual({ spec: bed, libraryItemId: 'lib-1' });
  });

  it('rejects anything else', () => {
    expect(decodeItemDrag(null)).toBeNull();
    expect(decodeItemDrag(transfer(undefined))).toBeNull();
    expect(decodeItemDrag(transfer('not json'))).toBeNull();
    expect(decodeItemDrag(transfer('{"spec":{"name":""}}'))).toBeNull();
    expect(decodeItemDrag(transfer(JSON.stringify({ spec: { ...bed, widthCm: 5 } })))).toBeNull();
    expect(decodeItemDrag(transfer(JSON.stringify({ spec: { ...bed, kind: 'model' } })))).toBeNull(); // no modelAssetId
  });
});

describe('placeSpec', () => {
  it('adds one item to the active layout as one step, selects it, and undo removes it', () => {
    const store = calibrated();
    const before = store.getState().history.past.length;
    const id = placeSpec(store, bed, { at: { x: 400, y: 300 } });
    expect(id).not.toBeNull();
    const p = id ? store.getState().doc.placements[id] : undefined;
    expect(p).toMatchObject({
      name: 'Double bed',
      layoutId: 'layout-1',
      xCm: 400,
      yCm: 300,
      rotationDeg: 0,
      locked: false,
    });
    expect(p?.sortIndex).toBe(2); // above p1 (0) and p2 (1)
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: [id] });
    store.getState().undo();
    expect(layoutItems(store)).toHaveLength(2);
  });

  it('keeps the library id as provenance and gives every item its own lineage', () => {
    const store = calibrated();
    const a = placeSpec(store, bed, { at: { x: 0, y: 0 }, libraryItemId: 'lib-9' });
    const b = placeSpec(store, bed, { at: { x: 300, y: 0 } });
    const [pa, pb] = [a, b].map((id) => (id ? store.getState().doc.placements[id] : undefined));
    expect(pa?.libraryItemId).toBe('lib-9');
    expect(pb?.libraryItemId).toBeNull();
    expect(pa?.lineageId).not.toBe(pb?.lineageId);
  });

  it('without a position it uses the view centre and shifts off an item that is already there', () => {
    const store = calibrated();
    store.getState().setCamera2D({ cx: 500, cy: 400, zoom: 1 });
    expect(viewCentre(store.getState())).toEqual({ x: 500, y: 400 });
    const first = placeSpec(store, bed);
    const second = placeSpec(store, bed);
    const [a, b] = [first, second].map((id) => (id ? store.getState().doc.placements[id] : undefined));
    expect([a?.xCm, a?.yCm]).toEqual([500, 400]);
    expect([b?.xCm, b?.yCm]).toEqual([525, 425]);
  });

  it('the view centre follows the orbit target in 3D-only mode and falls back to the walls', () => {
    const store = calibrated();
    store.getState().setViewMode('3d');
    store.getState().setCamera3D({ position: [10, 10, 10], target: [2, 0, 3] });
    expect(viewCentre(store.getState())).toEqual({ x: 200, y: 300 });
    const walls = makeStore();
    const centre = viewCentre(walls.getState()); // the two stub walls span (0, 0) to (300, 300), plus their thickness
    expect(Math.abs(centre.x - 150)).toBeLessThan(10);
    expect(Math.abs(centre.y - 150)).toBeLessThan(10);
  });

  it('a refused op (outside the world) adds nothing and toasts', () => {
    const store = calibrated();
    expect(placeSpec(store, bed, { at: { x: 1e9, y: 0 } })).toBeNull();
    expect(layoutItems(store)).toHaveLength(2);
    expect(store.getState().toasts.length).toBe(1);
  });
});

describe('drops (R-33)', () => {
  const dropEvent = (payload: string | null, client = { x: 0, y: 0 }) =>
    ({
      dataTransfer: { getData: (t: string) => (t === ITEM_DRAG_MIME && payload ? payload : '') },
      clientX: client.x,
      clientY: client.y,
      target: { closest: () => null, getBoundingClientRect: () => ({ left: 10, top: 20 }) },
    }) as unknown as DragEvent;

  it('refuses outside Furnish or before the scale is set', () => {
    const store = makeStore();
    expect(dropRefusal(store)).toBe('Set the scale first.');
    store.getState().execute('Calibrate', (d) => {
      d.calibration = CAL;
    });
    expect(dropRefusal(store)).toBeNull();
    store.getState().setStep('setup');
    expect(dropRefusal(store)).toMatch(/Furnish/);
  });

  it('2D: the centre lands under the pointer', () => {
    const store = calibrated();
    // zoom 2: 1 world cm = 2 css px; the camera centre (50, 40) raster px is the middle of a 400 x 300 view.
    const viewport = new Viewport({ cx: 50, cy: 40, zoom: 2 }, 400, 300, 1);
    const e = dropEvent(encodeItemDrag({ spec: bed, libraryItemId: null }), { x: 10 + 100, y: 20 + 50 });
    handlePlanDrop(e, { store, viewport, layoutId: 'layout-1' });
    const added = layoutItems(store).find((p) => p.name === 'Double bed');
    // screen (100, 50) -> world ((100 - 200) / 2 + 50, (50 - 150) / 2 + 40) = (0, -10)
    expect([added?.xCm, added?.yCm]).toEqual([0, -10]);
  });

  it('2D: ignores foreign drags and refuses with a toast when the step is wrong', () => {
    const store = calibrated();
    const viewport = new Viewport({ cx: 0, cy: 0, zoom: 1 }, 400, 300, 1);
    handlePlanDrop(dropEvent(null), { store, viewport, layoutId: null });
    expect(layoutItems(store)).toHaveLength(2);
    store.getState().setStep('setup');
    handlePlanDrop(dropEvent(encodeItemDrag({ spec: bed, libraryItemId: null })), { store, viewport, layoutId: null });
    expect(layoutItems(store)).toHaveLength(2);
    expect(store.getState().toasts).toHaveLength(1);
  });

  it('3D: the pointer ray meets the floor (x -> x, z -> y)', () => {
    expect(floorPointOfRay({ origin: [1, 2, 3], dir: [0, -1, 0] })).toEqual({ x: 100, y: 300 });
    const slanted = floorPointOfRay({ origin: [0, 4, 0], dir: [0.5, -1, 0.25] });
    expect(slanted?.x).toBeCloseTo(200, 6);
    expect(slanted?.y).toBeCloseTo(100, 6);
    expect(floorPointOfRay({ origin: [0, 4, 0], dir: [1, 0, 0] })).toBeNull(); // horizon
    expect(floorPointOfRay({ origin: [0, 4, 0], dir: [0, 1, 0] })).toBeNull(); // sky
    expect(floorPointOfRay({ origin: [0, 4, 0], dir: [1, -0.0001, 0] })).toBeNull(); // beyond the world
  });

  it('3D: a drop adds the item where the ray hits the floor', () => {
    const store = calibrated();
    const e = dropEvent(encodeItemDrag({ spec: bed, libraryItemId: null }));
    handleSceneDrop(e, { store, ray: { origin: [2, 5, 1], dir: [0, -1, 0] }, layoutId: 'layout-1' });
    const added = layoutItems(store).find((p) => p.name === 'Double bed');
    expect([added?.xCm, added?.yCm]).toEqual([200, 100]);
    handleSceneDrop(e, { store, ray: { origin: [2, 5, 1], dir: [0, 1, 0] }, layoutId: 'layout-1' });
    expect(layoutItems(store)).toHaveLength(3);
    expect(store.getState().toasts.some((t) => t.text.includes('floor'))).toBe(true);
  });
});
