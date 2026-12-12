import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

export interface SegmentLike {
  p: Vec2;
  q: Vec2;
}

/** Projection parameter t of `pt` on segment p->q, unclamped (t = 0 at p, 1 at q). */
export const projectionParameter: (seg: SegmentLike, pt: Vec2) => number = () =>
  notImplemented('projectionParameter', WP);
export const closestPointOnSegment: (seg: SegmentLike, pt: Vec2) => Vec2 = () =>
  notImplemented('closestPointOnSegment', WP);
export const distanceToSegment: (seg: SegmentLike, pt: Vec2) => number = () => notImplemented('distanceToSegment', WP);
/** Proper or touching intersection point of two segments; null when parallel or disjoint. */
export const segmentIntersection: (s1: SegmentLike, s2: SegmentLike) => Vec2 | null = () =>
  notImplemented('segmentIntersection', WP);
