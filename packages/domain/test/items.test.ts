import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildParts,
  CATALOG,
  type CatalogType,
  catalogEntry,
  footprintCorners,
  frontTick,
  type ItemSpec,
  localToWorld,
  lockedResize,
  newPlacementFromSpec,
  type Part,
  worldToLocal,
} from '../src';

const EPS = 1e-9;

const catalogSpec = (type: CatalogType, widthCm: number, depthCm: number, heightCm: number) => ({
  kind: 'catalog' as const,
  catalogType: type,
  widthCm,
  depthCm,
  heightCm,
});

function expectPartsValid(parts: Part[], W: number, D: number, H: number, label: string) {
  expect(parts.length, `${label}: has parts`).toBeGreaterThan(0);
  for (const p of parts) {
    const tag = `${label} ${p.shape} ${JSON.stringify(p)}`;
    for (let a = 0; a < 3; a++) {
      expect(Number.isFinite(p.center[a]) && Number.isFinite(p.size[a]), `${tag}: finite`).toBe(true);
      expect(p.size[a] as number, `${tag}: positive size`).toBeGreaterThan(0);
    }
    expect(p.shade, `${tag}: shade`).toBeGreaterThanOrEqual(0.5);
    expect(p.shade, `${tag}: shade`).toBeLessThanOrEqual(1.2);
    if (p.shape === 'cylinder') expect(p.size[0], `${tag}: round`).toBe(p.size[2]);
    const half: [number, number, number] = [W / 2, 0, D / 2];
    expect((p.center[0] as number) - (p.size[0] as number) / 2, `${tag}: x min`).toBeGreaterThanOrEqual(-half[0] - EPS);
    expect((p.center[0] as number) + (p.size[0] as number) / 2, `${tag}: x max`).toBeLessThanOrEqual(half[0] + EPS);
    expect((p.center[1] as number) - (p.size[1] as number) / 2, `${tag}: y min`).toBeGreaterThanOrEqual(-EPS);
    expect((p.center[1] as number) + (p.size[1] as number) / 2, `${tag}: y max`).toBeLessThanOrEqual(H + EPS);
    expect((p.center[2] as number) - (p.size[2] as number) / 2, `${tag}: z min`).toBeGreaterThanOrEqual(-half[2] - EPS);
    expect((p.center[2] as number) + (p.size[2] as number) / 2, `${tag}: z max`).toBeLessThanOrEqual(half[2] + EPS);
  }
}

describe('CATALOG', () => {
  it('has the 19 types of R-30 with the plan defaults', () => {
    expect(CATALOG).toHaveLength(19);
    expect(new Set(CATALOG.map((e) => e.type)).size).toBe(19);
    const dims = (t: CatalogType) => Object.values(catalogEntry(t).defaults);
    expect(dims('double-bed')).toEqual([160, 200, 100]);
    expect(dims('single-bed')).toEqual([90, 200, 100]);
    expect(dims('sofa')).toEqual([200, 90, 85]);
    expect(dims('armchair')).toEqual([80, 85, 85]);
    expect(dims('wardrobe')).toEqual([100, 60, 200]);
    expect(dims('chest-of-drawers')).toEqual([80, 45, 90]);
    expect(dims('bookshelf')).toEqual([80, 30, 180]);
    expect(dims('tv-stand')).toEqual([160, 40, 50]);
    expect(dims('dining-table')).toEqual([160, 90, 75]);
    expect(dims('chair')).toEqual([45, 50, 90]);
    expect(dims('desk')).toEqual([120, 60, 75]);
    expect(dims('fridge')).toEqual([60, 65, 185]);
    expect(dims('kitchen-cabinet')).toEqual([60, 60, 90]);
    expect(dims('washing-machine')).toEqual([60, 60, 85]);
    expect(dims('bathtub')).toEqual([170, 75, 55]);
    expect(dims('toilet')).toEqual([38, 70, 80]);
    expect(dims('wash-basin')).toEqual([60, 45, 85]);
    expect(dims('rug')).toEqual([200, 140, 1]);
    expect(dims('plant')).toEqual([40, 40, 120]);
  });

  it('only the rug does not collide, and colours are lower-case #rrggbb', () => {
    expect(CATALOG.filter((e) => !e.collides).map((e) => e.type)).toEqual(['rug']);
    for (const e of CATALOG) expect(e.defaultColor).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('catalogEntry throws for an unknown type', () => {
    expect(() => catalogEntry('sofa-bed' as CatalogType)).toThrow();
  });
});

describe('buildParts', () => {
  it('box -> one full box, model -> nothing', () => {
    expect(buildParts({ kind: 'box', catalogType: null, widthCm: 50, depthCm: 30, heightCm: 20 })).toEqual([
      { shape: 'box', center: [0, 10, 0], size: [50, 20, 30], shade: 1 },
    ]);
    expect(buildParts({ kind: 'model', catalogType: null, widthCm: 50, depthCm: 30, heightCm: 20 })).toEqual([]);
  });

  it('every catalog default builds', () => {
    for (const e of CATALOG) {
      const { widthCm, depthCm, heightCm } = e.defaults;
      expectPartsValid(buildParts(catalogSpec(e.type, widthCm, depthCm, heightCm)), widthCm, depthCm, heightCm, e.type);
    }
  });

  it('R-30: every type at minimum, default and maximum sizes has positive parts inside the W x D x H box', () => {
    for (const e of CATALOG) {
      const { widthCm, depthCm, heightCm } = e.defaults;
      const sizes: [number, number, number][] = [
        [10, 10, 1],
        [widthCm, depthCm, heightCm],
        [2000, 2000, 500],
        [10, 2000, 1],
        [2000, 10, 500],
        [10, 10, 500],
        [2000, 2000, 1],
      ];
      for (const [w, d, h] of sizes) {
        expectPartsValid(buildParts(catalogSpec(e.type, w, d, h)), w, d, h, `${e.type} ${w}x${d}x${h}`);
      }
    }
  });

  it('R-30 (property): any size in range keeps every part positive and inside the box', () => {
    const types = CATALOG.map((e) => e.type);
    fc.assert(
      fc.property(
        fc.constantFrom(...types),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 1, max: 500, noNaN: true }),
        (type, w, d, h) => {
          expectPartsValid(buildParts(catalogSpec(type, w, d, h)), w, d, h, type);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('bed mattress top is at 50 % of H and the headboard rises to full H at the back', () => {
    for (const type of ['double-bed', 'single-bed'] as const) {
      const { widthCm: W, depthCm: D, heightCm: H } = catalogEntry(type).defaults;
      const parts = buildParts(catalogSpec(type, W, D, H));
      const top = (p: Part) => (p.center[1] as number) + (p.size[1] as number) / 2;
      const mattress = parts.find((p) => Math.abs(top(p) - H / 2) < EPS && (p.size[0] as number) > W * 0.8);
      expect(mattress, `${type} mattress`).toBeDefined();
      const headboard = parts.find((p) => Math.abs(top(p) - H) < EPS && (p.size[0] as number) === W);
      expect(headboard, `${type} headboard`).toBeDefined();
      expect((headboard?.center[2] as number) < 0).toBe(true);
    }
    const parts = buildParts(catalogSpec('double-bed', 160, 200, 100));
    expect(Math.max(...parts.map((p) => (p.center[1] as number) + (p.size[1] as number) / 2))).toBeCloseTo(100, 9);
  });

  it('geometry depends only on W x D x H: sofa seat is at the front (+z), backrest at the back (-z)', () => {
    const parts = buildParts(catalogSpec('sofa', 200, 90, 85));
    const tall = parts.filter((p) => Math.abs((p.center[1] as number) + (p.size[1] as number) / 2 - 85) < EPS);
    expect(tall.length).toBeGreaterThan(0);
    for (const p of tall) expect(p.center[2] as number).toBeLessThan(0);
  });

  it('chair back is behind the seat', () => {
    const parts = buildParts(catalogSpec('chair', 45, 50, 90));
    const backrest = parts.find((p) => (p.center[1] as number) > 60 && (p.size[0] as number) > 20);
    expect(backrest).toBeDefined();
    expect(backrest?.center[2] as number).toBeLessThan(-15);
  });

  it('part counts stay small enough for instancing (<= 25 per item)', () => {
    for (const e of CATALOG) {
      const { widthCm, depthCm, heightCm } = e.defaults;
      expect(buildParts(catalogSpec(e.type, widthCm, depthCm, heightCm)).length).toBeLessThanOrEqual(25);
    }
  });
});

describe('footprint helpers', () => {
  const box = { widthCm: 100, depthCm: 40 };
  const close = (a: { x: number; y: number }, x: number, y: number) => {
    expect(a.x).toBeCloseTo(x, 9);
    expect(a.y).toBeCloseTo(y, 9);
  };

  it('unrotated corners are back-left, back-right, front-right, front-left around the centre', () => {
    const [bl, br, fr, fl] = footprintCorners(box, { xCm: 500, yCm: 300, rotationDeg: 0 });
    close(bl, 450, 280);
    close(br, 550, 280);
    close(fr, 550, 320);
    close(fl, 450, 320);
  });

  it('rotation is clockwise on screen: 90 deg turns the front (+y) towards -x', () => {
    const pose = { xCm: 0, yCm: 0, rotationDeg: 90 };
    close(localToWorld(pose, { x: 0, y: 20 }), -20, 0);
    close(localToWorld(pose, { x: 10, y: 0 }), 0, 10);
    const [bl] = footprintCorners(box, pose);
    close(bl, 20, -50);
  });

  it('front tick starts at the middle of the front edge and points into the footprint', () => {
    const tick = frontTick(box, { xCm: 0, yCm: 0, rotationDeg: 0 });
    close(tick.a, 0, 20);
    close(tick.b, 0, 10);
    const rotated = frontTick(box, { xCm: 0, yCm: 0, rotationDeg: 90 });
    close(rotated.a, -20, 0);
    close(rotated.b, -10, 0);
    const small = frontTick({ widthCm: 10, depthCm: 10 }, { xCm: 0, yCm: 0, rotationDeg: 0 });
    close(small.a, 0, 5);
    close(small.b, 0, 2.5);
  });

  it('worldToLocal inverts localToWorld (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: 0, max: 360, noNaN: true }),
        fc.double({ min: -1e3, max: 1e3, noNaN: true }),
        fc.double({ min: -1e3, max: 1e3, noNaN: true }),
        (x, y, deg, px, py) => {
          const pose = { xCm: x, yCm: y, rotationDeg: deg };
          const back = worldToLocal(pose, localToWorld(pose, { x: px, y: py }));
          expect(back.x).toBeCloseTo(px, 6);
          expect(back.y).toBeCloseTo(py, 6);
        },
      ),
    );
  });
});

describe('lockedResize', () => {
  const base = { w: 200, d: 90, h: 85 };

  it('scales all three dimensions by the changed ratio', () => {
    expect(lockedResize(base, 'w', 100)).toEqual({ w: 100, d: 45, h: 42.5 });
    const byD = lockedResize(base, 'd', 180);
    expect(byD.d).toBe(180);
    expect(byD.w).toBeCloseTo(400, 9);
    expect(byD.h).toBeCloseTo(170, 9);
    expect(lockedResize(base, 'h', 85)).toEqual(base);
  });

  it('keeps every dimension inside its item range by limiting the factor', () => {
    const big = lockedResize(base, 'w', 5000);
    expect(big.h).toBeCloseTo(500, 9); // H hits its maximum first
    expect(big.w).toBeCloseTo((200 * 500) / 85, 9);
    const small = lockedResize(base, 'w', 1);
    expect(small.d).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(small.w).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(small.h).toBeGreaterThanOrEqual(1);
  });

  it('ignores a non-positive or non-finite request', () => {
    for (const v of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(lockedResize(base, 'w', v)).toEqual(base);
  });

  it('property: ratios are preserved and ranges respected', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 10, max: 2000, noNaN: true }),
        fc.double({ min: 1, max: 500, noNaN: true }),
        fc.constantFrom('w' as const, 'd' as const, 'h' as const),
        fc.double({ min: 0.5, max: 4000, noNaN: true }),
        (w, d, h, changed, value) => {
          const r = lockedResize({ w, d, h }, changed, value);
          expect(r.w / r.d).toBeCloseTo(w / d, 6);
          expect(r.h / r.d).toBeCloseTo(h / d, 6);
          expect(r.w).toBeGreaterThanOrEqual(10 - 1e-6);
          expect(r.w).toBeLessThanOrEqual(2000 + 1e-6);
          expect(r.d).toBeGreaterThanOrEqual(10 - 1e-6);
          expect(r.d).toBeLessThanOrEqual(2000 + 1e-6);
          expect(r.h).toBeGreaterThanOrEqual(1 - 1e-6);
          expect(r.h).toBeLessThanOrEqual(500 + 1e-6);
        },
      ),
    );
  });
});

describe('newPlacementFromSpec', () => {
  const spec: ItemSpec = {
    name: 'Sofa',
    kind: 'catalog',
    catalogType: 'sofa',
    modelAssetId: null,
    widthCm: 200,
    depthCm: 90,
    heightCm: 85,
    elevationCm: 5,
    color: '#7a8c99',
    collides: true,
    notes: 'n',
  };
  const args = { id: 'p1', layoutId: 'l1', lineageId: 'lin1', libraryItemId: 'lib1', xCm: 10, yCm: 20, sortIndex: 3 };

  it('copies the spec and sets pose, provenance and defaults', () => {
    expect(newPlacementFromSpec(spec, args)).toEqual({
      ...spec,
      ...args,
      rotationDeg: 0,
      lockProportions: false,
      locked: false,
    });
  });

  it('normalises rotation into [0, 360)', () => {
    expect(newPlacementFromSpec(spec, { ...args, rotationDeg: -90 }).rotationDeg).toBe(270);
    expect(newPlacementFromSpec(spec, { ...args, rotationDeg: 360 }).rotationDeg).toBe(0);
    expect(newPlacementFromSpec(spec, { ...args, rotationDeg: 450 }).rotationDeg).toBe(90);
  });

  it('model items lock proportions by default', () => {
    const model = { ...spec, kind: 'model' as const, catalogType: null, modelAssetId: 'asset-1' };
    expect(newPlacementFromSpec(model, args).lockProportions).toBe(true);
  });

  it('is a snapshot: extra fields of a library item do not leak and the spec is not shared', () => {
    const libraryItem = { ...spec, id: 'lib1', createdAt: 'x', updatedAt: 'y' };
    const placement = newPlacementFromSpec(libraryItem, args);
    expect(placement.id).toBe('p1');
    expect(placement).not.toHaveProperty('createdAt');
    expect(placement).not.toHaveProperty('updatedAt');
  });
});
