import { cross, dot } from '../geom/vec';
import type { ItemBox, Pose } from '../items/footprint';
import type { Vec2 } from '../model/types';
import type { FaceSegment } from '../walls/geometry';
import { COLLISION_EPS_CM } from './collisions';
import { type ItemEdge, itemEdgeFrame } from './snapItem';

/** Distance feedback (R-51). */
export interface Clearance {
  side: ItemEdge;
  from: Vec2;
  to: Vec2;
  distanceCm: number;
}

const SIDES: readonly ItemEdge[] = ['front', 'back', 'left', 'right'];
const DEFAULT_MAX_CM = 500;

/**
 * For each side, a ray from the middle of that edge outward along the item's local axis to the nearest wall face it
 * hits from the open side (face normal toward the ray origin, z-range overlapping the item), if within `maxCm`.
 * Sides without a hit are omitted. Order: front, back, left, right.
 */
export function measureClearances(
  box: ItemBox,
  pose: Pose,
  faces: readonly FaceSegment[],
  maxCm: number = DEFAULT_MAX_CM,
): Clearance[] {
  const zMin = box.elevationCm;
  const zMax = box.elevationCm + box.heightCm;
  const out: Clearance[] = [];
  for (const side of SIDES) {
    const { mid, normal: dir } = itemEdgeFrame(box, pose, side);
    let nearest = Number.POSITIVE_INFINITY;
    for (const f of faces) {
      if (Math.min(zMax, f.zMaxCm) - Math.max(zMin, f.zMinCm) <= COLLISION_EPS_CM) continue;
      if (dot(f.normal, dir) >= 0) continue;
      const e = { x: f.q.x - f.p.x, y: f.q.y - f.p.y };
      const den = cross(dir, e);
      if (Math.abs(den) < 1e-12) continue;
      const w = { x: f.p.x - mid.x, y: f.p.y - mid.y };
      const t = cross(w, e) / den;
      const s = cross(w, dir) / den;
      if (s < 0 || s > 1 || t < -1e-9 || t > maxCm) continue;
      if (t < nearest) nearest = Math.max(0, t);
    }
    if (nearest <= maxCm) {
      out.push({
        side,
        from: mid,
        to: { x: mid.x + dir.x * nearest, y: mid.y + dir.y * nearest },
        distanceCm: nearest,
      });
    }
  }
  return out;
}
