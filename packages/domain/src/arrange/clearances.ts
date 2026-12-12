import type { ItemBox, Pose } from '../items/footprint';
import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';
import type { FaceSegment } from '../walls/geometry';

/** Distance feedback (R-51). */
export interface Clearance {
  side: 'front' | 'back' | 'left' | 'right';
  from: Vec2;
  to: Vec2;
  distanceCm: number;
}

/** `maxCm` defaults to 500. */
export const measureClearances: (
  box: ItemBox,
  pose: Pose,
  faces: readonly FaceSegment[],
  maxCm?: number,
) => Clearance[] = () => notImplemented('measureClearances', 'WP-07');
