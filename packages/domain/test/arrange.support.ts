import type { Id, ItemKind, Placement } from '../src';

export interface ItemInit {
  rotationDeg?: number;
  elevationCm?: number;
  heightCm?: number;
  collides?: boolean;
  sortIndex?: number;
  kind?: ItemKind;
  name?: string;
  layoutId?: Id;
}

export function item(
  id: Id,
  xCm: number,
  yCm: number,
  widthCm: number,
  depthCm: number,
  init: ItemInit = {},
): Placement {
  return {
    id,
    layoutId: init.layoutId ?? 'layout-1',
    lineageId: `lineage-${id}`,
    libraryItemId: null,
    name: init.name ?? id,
    kind: init.kind ?? 'box',
    catalogType: null,
    modelAssetId: null,
    widthCm,
    depthCm,
    heightCm: init.heightCm ?? 50,
    elevationCm: init.elevationCm ?? 0,
    color: '#aabbcc',
    collides: init.collides ?? true,
    notes: '',
    xCm,
    yCm,
    rotationDeg: init.rotationDeg ?? 0,
    lockProportions: false,
    locked: false,
    sortIndex: init.sortIndex ?? 0,
  };
}
