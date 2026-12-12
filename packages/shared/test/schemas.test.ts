import { createDefaultDoc, type Placement, type ProjectDoc, type Wall, WORLD_EXTENT_CM } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import {
  AppSettingsSchema,
  DetectionRunInputSchema,
  ItemSpecSchema,
  LibraryItemPatchSchema,
  ModelImportMetaSchema,
  OpeningSchema,
  PlacementSchema,
  ProjectDocSchema,
  SaveDocRequestSchema,
  ViewStateSchema,
  WallSchema,
} from '../src';

const wall = (over: Partial<Wall> = {}): Wall => ({
  id: 'w1',
  a: { x: 0, y: 0 },
  b: { x: 300, y: 0 },
  thicknessCm: 12,
  heightCm: 260,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
  ...over,
});

const placement = (over: Partial<Placement> = {}): Placement => ({
  id: 'p1',
  layoutId: 'l1',
  lineageId: 'lin1',
  libraryItemId: null,
  name: 'Sofa',
  kind: 'catalog',
  catalogType: 'sofa',
  modelAssetId: null,
  widthCm: 200,
  depthCm: 90,
  heightCm: 85,
  elevationCm: 0,
  color: '#aabbcc',
  collides: true,
  notes: '',
  xCm: 100,
  yCm: 100,
  rotationDeg: 0,
  lockProportions: false,
  locked: false,
  sortIndex: 0,
  ...over,
});

const baseDoc = (): ProjectDoc => createDefaultDoc({ layoutId: 'l1', createdAt: '2026-01-01T00:00:00.000Z' });

describe('ProjectDocSchema', () => {
  it('round-trips the default document', () => {
    const doc = baseDoc();
    expect(ProjectDocSchema.parse(doc)).toEqual(doc);
  });

  it('round-trips a document with walls, openings and placements', () => {
    const doc = baseDoc();
    doc.walls.w1 = wall();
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
    doc.placements.p1 = placement();
    expect(ProjectDocSchema.parse(doc)).toEqual(doc);
  });

  it('rejects an opening on an unknown wall, with the path', () => {
    const doc = baseDoc();
    doc.openings.o1 = {
      id: 'o1',
      wallId: 'missing',
      type: 'door',
      status: 'confirmed',
      offsetCm: 10,
      widthCm: 80,
      heightCm: 205,
      sillCm: 0,
      hinge: 'start',
      swing: 'left',
      guessedType: null,
    };
    const r = ProjectDocSchema.safeParse(doc);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['openings', 'o1', 'wallId']);
  });

  it('rejects a placement on an unknown layout and a document without layouts', () => {
    const doc = baseDoc();
    doc.placements.p1 = placement({ layoutId: 'nope' });
    expect(ProjectDocSchema.safeParse(doc).success).toBe(false);
    const noLayouts = { ...baseDoc(), layouts: {} };
    expect(ProjectDocSchema.safeParse(noLayouts).success).toBe(false);
  });

  it('rejects a document from a newer schema version', () => {
    expect(ProjectDocSchema.safeParse({ ...baseDoc(), schemaVersion: 2 }).success).toBe(false);
  });
});

describe('finite and bounded numbers', () => {
  it.each([
    ['NaN', Number.NaN],
    ['+Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
  ])('rejects %s in a wall coordinate, a settings field and a placement pose', (_name, bad) => {
    expect(WallSchema.safeParse(wall({ a: { x: bad, y: 0 } })).success).toBe(false);
    const doc = baseDoc();
    doc.settings.planOpacityFurnish = bad;
    expect(ProjectDocSchema.safeParse(doc).success).toBe(false);
    expect(PlacementSchema.safeParse(placement({ xCm: bad })).success).toBe(false);
    expect(PlacementSchema.safeParse(placement({ rotationDeg: bad })).success).toBe(false);
  });

  it('rejects coordinates outside the world extent and accepts the boundary', () => {
    expect(WallSchema.safeParse(wall({ b: { x: WORLD_EXTENT_CM + 1, y: 0 } })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ a: { x: 0, y: -WORLD_EXTENT_CM - 1 } })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ b: { x: WORLD_EXTENT_CM, y: 0 } })).success).toBe(true);
    expect(PlacementSchema.safeParse(placement({ yCm: WORLD_EXTENT_CM + 0.5 })).success).toBe(false);
  });

  it('rejects a 0.5 cm wall and accepts a 1 cm wall', () => {
    expect(WallSchema.safeParse(wall({ b: { x: 0.5, y: 0 } })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ b: { x: 0, y: 0 } })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ b: { x: 1, y: 0 } })).success).toBe(true);
  });

  it('enforces thickness and height ranges', () => {
    expect(WallSchema.safeParse(wall({ thicknessCm: 1.9 })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ thicknessCm: 100.1 })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ heightCm: 49 })).success).toBe(false);
    expect(WallSchema.safeParse(wall({ heightCm: 501 })).success).toBe(false);
  });
});

describe('items', () => {
  const spec = () => {
    const {
      id: _id,
      layoutId: _l,
      lineageId: _li,
      libraryItemId: _lib,
      xCm: _x,
      yCm: _y,
      rotationDeg: _r,
      ...rest
    } = placement();
    const { lockProportions: _lp, locked: _lk, sortIndex: _s, ...itemSpec } = rest;
    return itemSpec;
  };

  it('accepts a valid spec and rejects out-of-range sizes and colours', () => {
    expect(ItemSpecSchema.safeParse(spec()).success).toBe(true);
    expect(ItemSpecSchema.safeParse({ ...spec(), widthCm: 9 }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), depthCm: 2001 }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), heightCm: 0.5 }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), elevationCm: 301 }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), color: 'red' }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), color: '#AABBCC' }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), name: '' }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), name: 'x'.repeat(81) }).success).toBe(false);
  });

  it('requires catalogType iff kind is catalog and modelAssetId iff kind is model', () => {
    expect(ItemSpecSchema.safeParse({ ...spec(), kind: 'box', catalogType: 'sofa' }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), kind: 'catalog', catalogType: null }).success).toBe(false);
    expect(ItemSpecSchema.safeParse({ ...spec(), kind: 'box', catalogType: null }).success).toBe(true);
    expect(ItemSpecSchema.safeParse({ ...spec(), kind: 'model', catalogType: null, modelAssetId: null }).success).toBe(
      false,
    );
    expect(ItemSpecSchema.safeParse({ ...spec(), kind: 'model', catalogType: null, modelAssetId: 'm1' }).success).toBe(
      true,
    );
  });

  it('keeps rotation in [0, 360)', () => {
    expect(PlacementSchema.safeParse(placement({ rotationDeg: 360 })).success).toBe(false);
    expect(PlacementSchema.safeParse(placement({ rotationDeg: -1 })).success).toBe(false);
    expect(PlacementSchema.safeParse(placement({ rotationDeg: 359.9 })).success).toBe(true);
  });

  it('library patch cannot change the kind or the model link', () => {
    expect(LibraryItemPatchSchema.safeParse({ name: 'New name', widthCm: 100 }).success).toBe(true);
    const stripped = LibraryItemPatchSchema.parse({ name: 'x', kind: 'box', modelAssetId: 'm' });
    expect(stripped).toEqual({ name: 'x' });
  });
});

describe('other schemas', () => {
  it('validates view state, app settings and detection run input', () => {
    const view = {
      step: 'furnish',
      viewMode: 'split',
      activeLayoutId: 'l1',
      camera2D: { cx: 1, cy: 2, zoom: 0.5 },
      camera3D: { position: [1, 2, 3], target: [0, 0, 0] },
      planHidden: false,
    };
    expect(ViewStateSchema.safeParse(view).success).toBe(true);
    expect(ViewStateSchema.safeParse({ ...view, viewMode: '4d' }).success).toBe(false);
    expect(ViewStateSchema.safeParse({ ...view, camera3D: { position: [1, 2], target: [0, 0, 0] } }).success).toBe(
      false,
    );
    expect(AppSettingsSchema.safeParse({ snapping: true, grid: false, splitRatio: 0.5 }).success).toBe(true);
    expect(AppSettingsSchema.safeParse({ snapping: true, grid: false, splitRatio: Number.NaN }).success).toBe(false);

    const run = {
      params: {
        roiPx: { x: 0, y: 0, width: 100, height: 100 },
        colorSamples: [],
        sensitivity: 0,
        minThicknessCm: 5,
        maxThicknessCm: 50,
        style: 'auto',
      },
      outcome: 'good',
      coverage: 0.9,
      durationMs: 1200,
      wallCount: 12,
    };
    expect(DetectionRunInputSchema.safeParse(run).success).toBe(true);
    expect(DetectionRunInputSchema.safeParse({ ...run, outcome: 'great' }).success).toBe(false);
    expect(DetectionRunInputSchema.safeParse({ ...run, durationMs: Number.POSITIVE_INFINITY }).success).toBe(false);
  });

  it('validates opening, model meta and save request', () => {
    expect(OpeningSchema.safeParse({ id: 'o', wallId: 'w' }).success).toBe(false);
    const meta = {
      name: 'Chair',
      widthCm: 50,
      depthCm: 50,
      heightCm: 90,
      color: '#112233',
      orientation: [0, 0, 0, 1],
      orientedBBoxM: { min: [0, 0, 0], max: [0.5, 0.9, 0.5] },
      triangleCount: 1000,
    };
    expect(ModelImportMetaSchema.safeParse(meta).success).toBe(true);
    expect(ModelImportMetaSchema.safeParse({ ...meta, orientation: [0, 0, 0] }).success).toBe(false);
    expect(SaveDocRequestSchema.safeParse({ baseRev: 1, doc: baseDoc() }).success).toBe(true);
    expect(SaveDocRequestSchema.safeParse({ baseRev: -1, doc: baseDoc() }).success).toBe(false);
  });
});
