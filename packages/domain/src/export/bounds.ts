import { notImplemented } from '../model/errors';
import type { Placement, Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

/** walls U items + 50 cm (R-63). */
export const planExportBounds: (
  geo: WallGeometry,
  placements: readonly Placement[],
  rasterWorld: { widthCm: number; heightCm: number } | null,
) => { min: Vec2; max: Vec2 } = () => notImplemented('planExportBounds', 'WP-07');
