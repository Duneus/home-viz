import { notImplemented } from '../model/errors';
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

export const newPlacementFromSpec: (spec: ItemSpec, args: NewPlacementArgs) => Placement = () =>
  notImplemented('newPlacementFromSpec', 'WP-05');
