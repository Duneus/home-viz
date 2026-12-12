import type { Vec2 } from '@hvm/domain';

/**
 * Small 2-D helpers for the bench and the generator. @hvm/domain's `geom` is not available while WP-01 is in
 * flight, and these few lines have no reason to depend on it.
 */
export interface Seg {
  a: Vec2;
  b: Vec2;
}

export const sub = (p: Vec2, q: Vec2): Vec2 => ({ x: p.x - q.x, y: p.y - q.y });
export const addv = (p: Vec2, q: Vec2): Vec2 => ({ x: p.x + q.x, y: p.y + q.y });
export const mul = (p: Vec2, k: number): Vec2 => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Vec2, q: Vec2): number => p.x * q.x + p.y * q.y;
export const length = (s: Seg): number => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
export const dist = (p: Vec2, q: Vec2): number => Math.hypot(p.x - q.x, p.y - q.y);
export const lerpv = (p: Vec2, q: Vec2, t: number): Vec2 => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** Unit direction a -> b; (0, 0) for a degenerate segment. */
export function unit(s: Seg): Vec2 {
  const l = length(s);
  return l === 0 ? { x: 0, y: 0 } : { x: (s.b.x - s.a.x) / l, y: (s.b.y - s.a.y) / l };
}

/** Parameter (cm from `a`) of the closest point of the segment to p, clamped to [0, length]. */
export function projectClamped(s: Seg, p: Vec2): number {
  const l = length(s);
  if (l === 0) return 0;
  return Math.min(l, Math.max(0, dot(sub(p, s.a), unit(s))));
}

export function distToSegment(s: Seg, p: Vec2): number {
  const t = projectClamped(s, p);
  return dist(p, addv(s.a, mul(unit(s), t)));
}

/** Undirected angle between two segments in degrees, in [0, 90]. */
export function undirectedAngleDeg(s: Seg, t: Seg): number {
  const u = unit(s);
  const v = unit(t);
  const c = Math.min(1, Math.abs(dot(u, v)));
  return (Math.acos(c) * 180) / Math.PI;
}
