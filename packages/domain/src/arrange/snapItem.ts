import type { ItemBox, Pose } from '../items/footprint';
import { notImplemented } from '../model/errors';
import type { Id } from '../model/types';
import type { FaceSegment } from '../walls/geometry';

/** Item snapping (R-42, R-43, R-44). */
export interface ItemSnapInput {
  box: ItemBox;
  pose: Pose; // proposed (unsnapped) pose
  faces: readonly FaceSegment[]; // geometry.faces; filtered by z-overlap internally
  others: readonly { id: Id; box: ItemBox; pose: Pose }[]; // R-43 (Should); [] until then
  toleranceCm: number;
  gridCm: number | null; // grid: 5 when G is on
  enabled: boolean; // false when Alt
}
export interface ItemSnapResult {
  pose: Pose;
  snapped: {
    edge: 'front' | 'back' | 'left' | 'right';
    target: { kind: 'wall'; face: FaceSegment } | { kind: 'item'; id: Id };
  }[];
  grid: boolean;
}

/**
 * 1) candidate faces: z-range overlaps [elev, elev+H], within tolerance, edge within 10 deg of parallel;
 * 2) best face: rotate to exactly parallel, translate edge flush (also pulls out penetration <= tol);
 * 3) second face roughly perpendicular to the first (corner) snaps the other axis;
 * 4) item edges (R-43) only on axes not wall-snapped; 5) grid on remaining axes (centre to 5 cm).
 */
export const snapItem: (i: ItemSnapInput) => ItemSnapResult = () => notImplemented('snapItem', 'WP-07');
