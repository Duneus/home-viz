import { DomainError } from '../model/errors';
import type { Vec2 } from '../model/types';

export interface Aabb {
  min: Vec2;
  max: Vec2;
}

export function aabbOfPoints(pts: readonly Vec2[]): Aabb {
  const first = pts[0];
  if (!first) throw new DomainError('INVALID_ARGUMENT', 'aabbOfPoints needs at least one point');
  let minX = first.x;
  let minY = first.y;
  let maxX = first.x;
  let maxY = first.y;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    else if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    else if (p.y > maxY) maxY = p.y;
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

/** Touching boxes overlap; `marginCm` grows both boxes (collision pre-checks). */
export const aabbOverlap = (a: Aabb, b: Aabb, marginCm = 0): boolean =>
  a.min.x - marginCm <= b.max.x + marginCm &&
  b.min.x - marginCm <= a.max.x + marginCm &&
  a.min.y - marginCm <= b.max.y + marginCm &&
  b.min.y - marginCm <= a.max.y + marginCm;

export const aabbUnion = (a: Aabb, b: Aabb): Aabb => ({
  min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) },
  max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) },
});
