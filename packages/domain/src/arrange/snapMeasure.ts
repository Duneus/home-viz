import { notImplemented } from '../model/errors';
import type { Placement, Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

export type MeasureSnapTarget = 'wall-corner' | 'wall-face' | 'item-corner' | 'item-edge';

/** Measure tool snapping (R-52, M6). */
export const snapMeasurePoint: (
  point: Vec2,
  geo: WallGeometry,
  placements: readonly Placement[],
  toleranceCm: number,
) => { point: Vec2; target: MeasureSnapTarget | null } = () => notImplemented('snapMeasurePoint', 'WP-07');
