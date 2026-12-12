import type { Vec2 } from '../model/types';

/** Shoelace area; the sign follows the winding (positive for the outline order used by wall solids). */
export function signedArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Vec2;
    const b = poly[(i + 1) % poly.length] as Vec2;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Area centroid; falls back to the vertex mean for a zero-area polygon. */
export function centroid(poly: readonly Vec2[]): Vec2 {
  let cx = 0;
  let cy = 0;
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Vec2;
    const q = poly[(i + 1) % poly.length] as Vec2;
    const w = p.x * q.y - q.x * p.y;
    a2 += w;
    cx += (p.x + q.x) * w;
    cy += (p.y + q.y) * w;
  }
  if (Math.abs(a2) > 1e-12) return { x: cx / (3 * a2), y: cy / (3 * a2) };
  if (poly.length === 0) return { x: 0, y: 0 };
  let mx = 0;
  let my = 0;
  for (const p of poly) {
    mx += p.x;
    my += p.y;
  }
  return { x: mx / poly.length, y: my / poly.length };
}

/** Even-odd ray casting (any winding, concave allowed). Points exactly on the boundary may go either way. */
export function pointInPolygon(pt: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec2;
    const b = poly[j] as Vec2;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** True when every turn has the same sign (collinear vertices allowed, tolerance `eps` on the cross product). */
export function isConvex(poly: readonly Vec2[], eps = 1e-9): boolean {
  const n = poly.length;
  if (n < 3) return false;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i] as Vec2;
    const b = poly[(i + 1) % n] as Vec2;
    const c = poly[(i + 2) % n] as Vec2;
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cr) <= eps) continue;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** Sutherland-Hodgman against one half-plane. Exact for convex input; for concave input the area is right. */
function clipByPlane(poly: readonly Vec2[], dist: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i] as Vec2;
    const prev = poly[(i + poly.length - 1) % poly.length] as Vec2;
    const dc = dist(cur);
    const dp = dist(prev);
    if (dc >= 0 !== dp >= 0) {
      const t = dp / (dp - dc);
      out.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
    }
    if (dc >= 0) out.push(cur);
  }
  return out;
}

/** Clips a convex polygon to the half-plane { p : dot(p - point, normal) >= 0 }. */
export function clipConvexByHalfPlane(poly: readonly Vec2[], point: Vec2, normal: Vec2): Vec2[] {
  return clipByPlane(poly, (p) => (p.x - point.x) * normal.x + (p.y - point.y) * normal.y);
}

/** Clips a convex polygon to the slab between two parallel lines perpendicular to `dir` at s0 and s1. */
export function clipConvexBySlab(poly: readonly Vec2[], origin: Vec2, dir: Vec2, s0: number, s1: number): Vec2[] {
  const along = (p: Vec2) => (p.x - origin.x) * dir.x + (p.y - origin.y) * dir.y;
  const lower = clipByPlane(poly, (p) => along(p) - s0);
  return clipByPlane(lower, (p) => s1 - along(p));
}

/** Penetration depth of two convex polygons by SAT (0 when separated or touching). Either winding. */
export function convexOverlapDepth(a: readonly Vec2[], b: readonly Vec2[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  let depth = Number.POSITIVE_INFINITY;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i] as Vec2;
      const q = poly[(i + 1) % poly.length] as Vec2;
      const ex = q.x - p.x;
      const ey = q.y - p.y;
      const l = Math.hypot(ex, ey);
      if (l === 0) continue;
      const nx = ey / l;
      const ny = -ex / l;
      let minA = Number.POSITIVE_INFINITY;
      let maxA = Number.NEGATIVE_INFINITY;
      for (const v of a) {
        const d = v.x * nx + v.y * ny;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      let minB = Number.POSITIVE_INFINITY;
      let maxB = Number.NEGATIVE_INFINITY;
      for (const v of b) {
        const d = v.x * nx + v.y * ny;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return 0;
      if (overlap < depth) depth = overlap;
    }
  }
  return Number.isFinite(depth) ? depth : 0;
}
