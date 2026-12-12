import type { Vec2 } from '../model/types';
import { cross, dot, len, sub } from './vec';

export interface SegmentLike {
  p: Vec2;
  q: Vec2;
}

/** Projection parameter t of `pt` on segment p->q, unclamped (t = 0 at p, 1 at q). 0 for a zero-length segment. */
export function projectionParameter(seg: SegmentLike, pt: Vec2): number {
  const d = sub(seg.q, seg.p);
  const l2 = dot(d, d);
  return l2 > 0 ? dot(sub(pt, seg.p), d) / l2 : 0;
}

export function closestPointOnSegment(seg: SegmentLike, pt: Vec2): Vec2 {
  const t = Math.min(1, Math.max(0, projectionParameter(seg, pt)));
  return { x: seg.p.x + (seg.q.x - seg.p.x) * t, y: seg.p.y + (seg.q.y - seg.p.y) * t };
}

export const distanceToSegment = (seg: SegmentLike, pt: Vec2): number => len(sub(pt, closestPointOnSegment(seg, pt)));

const T_EPS = 1e-9;

/** Proper or touching intersection point of two segments; null when parallel (incl. collinear) or disjoint. */
export function segmentIntersection(s1: SegmentLike, s2: SegmentLike): Vec2 | null {
  const r = sub(s1.q, s1.p);
  const s = sub(s2.q, s2.p);
  const denom = cross(r, s);
  if (denom === 0) return null;
  const qp = sub(s2.p, s1.p);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  if (t < -T_EPS || t > 1 + T_EPS || u < -T_EPS || u > 1 + T_EPS) return null;
  return { x: s1.p.x + r.x * t, y: s1.p.y + r.y * t };
}
