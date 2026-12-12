import type { Vec2 } from '../model/types';
import { cross, norm, sub } from './vec';

export interface LineLike {
  point: Vec2;
  dir: Vec2;
}

/** Infinite-line intersection; null when the lines are parallel (|cross| of the unit directions below `parallelEps`). */
export function intersectLines(l1: LineLike, l2: LineLike, parallelEps = 1e-9): Vec2 | null {
  const d1 = norm(l1.dir);
  const d2 = norm(l2.dir);
  const denom = cross(d1, d2);
  if (!(Math.abs(denom) >= parallelEps)) return null;
  const t = cross(sub(l2.point, l1.point), d2) / denom;
  return { x: l1.point.x + d1.x * t, y: l1.point.y + d1.y * t };
}
