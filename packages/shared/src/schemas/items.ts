import {
  ITEM_DEPTH_RANGE,
  ITEM_ELEVATION_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
  LAYOUT_NAME_LENGTH_RANGE,
  ROTATION_DEG_RANGE,
} from '@hvm/domain';
import { z } from 'zod';
import { finite, HexColorSchema, IdSchema, IsoDateTimeSchema, ranged, worldCoord } from './primitives';

export const CatalogTypeSchema = z.enum([
  'double-bed',
  'single-bed',
  'sofa',
  'armchair',
  'wardrobe',
  'chest-of-drawers',
  'bookshelf',
  'tv-stand',
  'dining-table',
  'chair',
  'desk',
  'fridge',
  'kitchen-cabinet',
  'washing-machine',
  'bathtub',
  'toilet',
  'wash-basin',
  'rug',
  'plant',
]);

export const LayoutSchema = z.object({
  id: IdSchema,
  name: z.string().min(LAYOUT_NAME_LENGTH_RANGE[0]).max(LAYOUT_NAME_LENGTH_RANGE[1]),
  sortOrder: finite,
  createdAt: IsoDateTimeSchema,
});

/** Shape shared by ItemSpec, Placement and LibraryItem. */
export const itemSpecShape = {
  name: z.string().min(ITEM_NAME_LENGTH_RANGE[0]).max(ITEM_NAME_LENGTH_RANGE[1]),
  kind: z.enum(['catalog', 'box', 'model']),
  catalogType: CatalogTypeSchema.nullable(),
  modelAssetId: IdSchema.nullable(),
  widthCm: ranged(ITEM_WIDTH_RANGE),
  depthCm: ranged(ITEM_DEPTH_RANGE),
  heightCm: ranged(ITEM_HEIGHT_RANGE),
  elevationCm: ranged(ITEM_ELEVATION_RANGE),
  color: HexColorSchema,
  collides: z.boolean(),
  notes: z.string(),
};

/** catalogType is set iff kind === 'catalog'; modelAssetId iff kind === 'model' (mirrors the SQL CHECKs). */
function checkKindConsistency(
  v: { kind: 'catalog' | 'box' | 'model'; catalogType: string | null; modelAssetId: string | null },
  ctx: z.RefinementCtx,
): void {
  if ((v.kind === 'catalog') !== (v.catalogType !== null)) {
    ctx.addIssue({ code: 'custom', path: ['catalogType'], message: "catalogType is set iff kind is 'catalog'" });
  }
  if ((v.kind === 'model') !== (v.modelAssetId !== null)) {
    ctx.addIssue({ code: 'custom', path: ['modelAssetId'], message: "modelAssetId is set iff kind is 'model'" });
  }
}

export const ItemSpecSchema = z.object(itemSpecShape).superRefine(checkKindConsistency);

export const PlacementSchema = z
  .object({
    ...itemSpecShape,
    id: IdSchema,
    layoutId: IdSchema,
    lineageId: IdSchema,
    libraryItemId: IdSchema.nullable(),
    xCm: worldCoord,
    yCm: worldCoord,
    rotationDeg: finite.min(ROTATION_DEG_RANGE[0]).lt(ROTATION_DEG_RANGE[1]),
    lockProportions: z.boolean(),
    locked: z.boolean(),
    sortIndex: finite,
  })
  .superRefine(checkKindConsistency);

/** POST /api/library body (= ItemSpec). */
export const LibraryItemInputSchema = ItemSpecSchema;
