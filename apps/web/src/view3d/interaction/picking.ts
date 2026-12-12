import { type Id, type Obb3, type Placement, rayObb3 } from '@hvm/domain';
import type { Ray3 } from './types';

export interface PlacementHit {
  id: Id;
  /** Distance from the ray origin to the entry point, in metres. */
  distanceM: number;
}

/** The item's W x D x H box in the three.js frame (metres, Y up): the same box `Selection3D` outlines. */
export function placementObb(p: Placement): Obb3 {
  return {
    center: [p.xCm / 100, (p.elevationCm + p.heightCm / 2) / 100, p.yCm / 100],
    halfSize: [p.widthCm / 200, p.heightCm / 200, p.depthCm / 200],
    rotationYRad: (-p.rotationDeg * Math.PI) / 180, // plan rotation is clockwise on screen: rotation.y = -theta
  };
}

/**
 * The item hit first by the ray, with the distance to it (R-56: items only; walls and openings are edited in 2D).
 * Ray against every item's oriented box, no BVH (A§7.8): 200 boxes cost far less than a millisecond.
 */
export function pickPlacementHit(ray: Ray3, placements: readonly Placement[]): PlacementHit | null {
  let best: PlacementHit | null = null;
  for (const p of placements) {
    const d = rayObb3(ray.origin, ray.dir, placementObb(p));
    if (d !== null && (best === null || d < best.distanceM)) best = { id: p.id, distanceM: d };
  }
  return best;
}

/** Id of the item hit first by the ray, or null. */
export function pickPlacement(ray: Ray3, placements: readonly Placement[]): Id | null {
  return pickPlacementHit(ray, placements)?.id ?? null;
}
