import type { Id, ItemSpec, Placement } from '../model/types';

export interface NewPlacementArgs {
  id: Id;
  layoutId: Id;
  lineageId: Id;
  libraryItemId: Id | null;
  xCm: number;
  yCm: number;
  rotationDeg?: number;
  sortIndex: number;
}

/** rotationDeg normalised into [0, 360). */
function normalizeDeg(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r + 0;
}

/**
 * A placement is a snapshot of the spec (R-34): only ItemSpec fields are copied, so passing a LibraryItem or a
 * Placement never leaks its id/timestamps. Lock proportions default to `kind === 'model'`; `locked` is false.
 */
export function newPlacementFromSpec(spec: ItemSpec, args: NewPlacementArgs): Placement {
  return {
    name: spec.name,
    kind: spec.kind,
    catalogType: spec.catalogType,
    modelAssetId: spec.modelAssetId,
    widthCm: spec.widthCm,
    depthCm: spec.depthCm,
    heightCm: spec.heightCm,
    elevationCm: spec.elevationCm,
    color: spec.color,
    collides: spec.collides,
    notes: spec.notes,
    id: args.id,
    layoutId: args.layoutId,
    lineageId: args.lineageId,
    libraryItemId: args.libraryItemId,
    xCm: args.xCm,
    yCm: args.yCm,
    rotationDeg: normalizeDeg(args.rotationDeg ?? 0),
    lockProportions: spec.kind === 'model',
    locked: false,
    sortIndex: args.sortIndex,
  };
}
