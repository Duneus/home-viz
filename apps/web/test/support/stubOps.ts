import {
  createDefaultDoc,
  DomainError,
  type Id,
  type Layout,
  type Placement,
  type ProjectDoc,
  type Wall,
} from '@hvm/domain';
import type { AppStoreApi } from '../../src/store/store';
import { createAppStore } from '../../src/store/store';

/** Test-local ops and fixtures: the real domain ops are stubs until WP-06/08, the store only needs *an* op. */

export const L1 = 'layout-1';
export const L2 = 'layout-2';

export const wall = (id: Id, ax = 0, ay = 0, bx = 300, by = 0): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: 12,
  heightCm: 260,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
});

export const placement = (id: Id, layoutId: Id, x = 100, y = 100, sortIndex = 0): Placement => ({
  id,
  layoutId,
  lineageId: `lineage-${id}`,
  libraryItemId: null,
  name: `Box ${id}`,
  kind: 'box',
  catalogType: null,
  modelAssetId: null,
  widthCm: 80,
  depthCm: 60,
  heightCm: 50,
  elevationCm: 0,
  color: '#aabbcc',
  collides: true,
  notes: '',
  xCm: x,
  yCm: y,
  rotationDeg: 0,
  lockProportions: false,
  locked: false,
  sortIndex,
});

/** Two layouts, two walls, two placements in layout 1 and one in layout 2. */
export function baseDoc(): ProjectDoc {
  const doc = createDefaultDoc({ layoutId: L1, createdAt: '2026-01-01T00:00:00.000Z' });
  doc.layouts[L2] = { id: L2, name: 'Layout 2', sortOrder: 1, createdAt: '2026-01-01T00:00:00.000Z' };
  doc.walls.w1 = wall('w1');
  doc.walls.w2 = wall('w2', 300, 0, 300, 300);
  doc.openings.o1 = {
    id: 'o1',
    wallId: 'w1',
    type: 'door',
    status: 'confirmed',
    offsetCm: 100,
    widthCm: 80,
    heightCm: 205,
    sillCm: 0,
    hinge: 'start',
    swing: 'left',
    guessedType: null,
  };
  doc.placements.p1 = placement('p1', L1, 100, 100, 0);
  doc.placements.p2 = placement('p2', L1, 200, 200, 1);
  doc.placements.p3 = placement('p3', L2, 150, 150, 0);
  return doc;
}

export function makeStore(doc: ProjectDoc = baseDoc(), over: { activeLayoutId?: Id } = {}): AppStoreApi {
  return createAppStore({
    projectId: 'proj-1',
    doc,
    view: {
      step: 'furnish',
      viewMode: '2d',
      activeLayoutId: over.activeLayoutId ?? L1,
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: null,
    modelAssets: [],
  });
}

/* ---- ops ---- */
export const moveWall =
  (id: Id, bx: number, by: number) =>
  (d: ProjectDoc): void => {
    const w = d.walls[id];
    if (!w) throw new DomainError('NOT_FOUND');
    if (Math.hypot(bx - w.a.x, by - w.a.y) < 1) throw new DomainError('DEGENERATE_WALL');
    w.b = { x: bx, y: by };
  };

export const setPose =
  (id: Id, x: number, y: number, rot = 0) =>
  (d: ProjectDoc): void => {
    const p = d.placements[id];
    if (!p) throw new DomainError('NOT_FOUND');
    p.xCm = x;
    p.yCm = y;
    p.rotationDeg = rot;
  };

export const addPlacement =
  (p: Placement) =>
  (d: ProjectDoc): void => {
    d.placements[p.id] = p;
  };

export const deletePlacement =
  (id: Id) =>
  (d: ProjectDoc): void => {
    delete d.placements[id];
  };

export const addWall =
  (w: Wall) =>
  (d: ProjectDoc): void => {
    d.walls[w.id] = w;
  };

export const deleteWall =
  (id: Id) =>
  (d: ProjectDoc): void => {
    delete d.walls[id];
    for (const o of Object.values(d.openings)) if (o.wallId === id) delete d.openings[o.id];
  };

export const createLayout =
  (l: Layout) =>
  (d: ProjectDoc): void => {
    d.layouts[l.id] = l;
  };

export const deleteLayout =
  (id: Id) =>
  (d: ProjectDoc): void => {
    if (Object.keys(d.layouts).length === 1) throw new DomainError('LAST_LAYOUT');
    delete d.layouts[id];
    for (const p of Object.values(d.placements)) if (p.layoutId === id) delete d.placements[p.id];
  };

export const rescale =
  (k: number) =>
  (d: ProjectDoc): number => {
    for (const w of Object.values(d.walls)) {
      w.a = { x: w.a.x * k, y: w.a.y * k };
      w.b = { x: w.b.x * k, y: w.b.y * k };
    }
    for (const p of Object.values(d.placements)) {
      p.xCm *= k;
      p.yCm *= k;
    }
    return k;
  };

export const setCalibration =
  (lengthCm: number) =>
  (d: ProjectDoc): void => {
    const old = d.calibration;
    d.calibration = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm };
    if (old) rescale(lengthCm / old.lengthCm)(d);
  };

export const setFloorColor =
  (c: string) =>
  (d: ProjectDoc): void => {
    d.settings.floorColor = c;
  };

export const writeNaN = (d: ProjectDoc): void => {
  const p = d.placements.p1;
  if (p) p.xCm = Number.NaN;
};

export const moveOpening =
  (id: Id, offsetCm: number, widthCm?: number) =>
  (d: ProjectDoc): void => {
    const o = d.openings[id];
    if (!o) throw new DomainError('NOT_FOUND');
    o.offsetCm = offsetCm;
    if (widthCm !== undefined) o.widthCm = widthCm;
  };
