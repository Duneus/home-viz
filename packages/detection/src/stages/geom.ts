import type { Vec2 } from '@hvm/domain';

/**
 * Small 2-D helpers private to detection. The domain `geom` module is owned by another package and is not a
 * dependency of the pure image pipeline; these are the few operations the stages need.
 */

export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const unit = (a: Vec2): Vec2 => {
  const l = len(a);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};

/** Undirected angle between two directions, in degrees [0, 90]. */
export function angleBetweenDeg(d1: Vec2, d2: Vec2): number {
  const l = len(d1) * len(d2);
  if (l === 0) return 0;
  const c = Math.min(1, Math.abs(dot(d1, d2)) / l);
  return (Math.acos(c) * 180) / Math.PI;
}

/** Closest point on segment ab to p: `t` in [0, 1] along ab, `dist` the distance. */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { t: number; point: Vec2; dist: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  const point = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return { t, point, dist: dist(p, point) };
}

/** Intersection of lines p + t d and q + u e. Null when (nearly) parallel. */
export function intersectLines(p: Vec2, d: Vec2, q: Vec2, e: Vec2): { t: number; u: number; point: Vec2 } | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9 * (len(d) * len(e) || 1)) return null;
  const qp = sub(q, p);
  const t = cross(qp, e) / den;
  const u = cross(qp, d) / den;
  return { t, u, point: { x: p.x + d.x * t, y: p.y + d.y * t } };
}

/** Ramer-Douglas-Peucker on an open polyline; returns the indices of the kept points (first and last always). */
export function rdpIndices(pts: readonly Vec2[], eps: number): number[] {
  const n = pts.length;
  if (n <= 2) return n === 0 ? [] : n === 1 ? [0] : [0, 1];
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop() as [number, number];
    const a = pts[lo] as Vec2;
    const b = pts[hi] as Vec2;
    let far = -1;
    let farD = eps;
    for (let i = lo + 1; i < hi; i++) {
      const d = closestOnSegment(pts[i] as Vec2, a, b).dist;
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([lo, far], [far, hi]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}
