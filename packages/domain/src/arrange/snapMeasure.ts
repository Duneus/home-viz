import { closestPointOnSegment } from '../geom/segment';
import { len, sub } from '../geom/vec';
import { footprintCorners } from '../items/footprint';
import type { Placement, Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

export type MeasureSnapTarget = 'wall-corner' | 'wall-face' | 'item-corner' | 'item-edge';

interface Candidate {
  point: Vec2;
  distance: number;
  target: MeasureSnapTarget;
}

/**
 * Measure tool snapping (R-52, M6). Corners (face ends, item corners) win over edges (face and item sides) when both
 * are within tolerance; the nearest wins within each class, wall before item on a tie.
 */
export function snapMeasurePoint(
  point: Vec2,
  geo: WallGeometry,
  placements: readonly Placement[],
  toleranceCm: number,
): { point: Vec2; target: MeasureSnapTarget | null } {
  let corner: Candidate | null = null;
  let edge: Candidate | null = null;
  const offerCorner = (c: Vec2, target: MeasureSnapTarget): void => {
    const distance = len(sub(point, c));
    if (distance <= toleranceCm && (!corner || distance < corner.distance)) corner = { point: c, distance, target };
  };
  const offerEdge = (a: Vec2, b: Vec2, target: MeasureSnapTarget): void => {
    const c = closestPointOnSegment({ p: a, q: b }, point);
    const distance = len(sub(point, c));
    if (distance <= toleranceCm && (!edge || distance < edge.distance)) edge = { point: c, distance, target };
  };

  for (const f of geo.faces) {
    offerCorner(f.p, 'wall-corner');
    offerCorner(f.q, 'wall-corner');
    offerEdge(f.p, f.q, 'wall-face');
  }
  for (const pl of placements) {
    const corners = footprintCorners(pl, { xCm: pl.xCm, yCm: pl.yCm, rotationDeg: pl.rotationDeg });
    corners.forEach((c, k) => {
      offerCorner(c, 'item-corner');
      offerEdge(c, corners[(k + 1) % 4] as Vec2, 'item-edge');
    });
  }

  const best = (corner ?? edge) as Candidate | null;
  return best ? { point: best.point, target: best.target } : { point, target: null };
}
