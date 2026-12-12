import type { Vec2 } from '../model/types';
import { signedArea } from './polygon';

const AREA_EPS = 1e-12;

const same = (p: Vec2, q: Vec2): boolean => p.x === q.x && p.y === q.y;

const orient = (a: Vec2, b: Vec2, c: Vec2): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/**
 * Ear clipping of a simple polygon (either winding). Returns triangles with positive signed area; zero-area
 * triangles are dropped. Used as the fallback for non-convex blocker halves, so it never fails: if no ear is
 * found (numerically degenerate input) the remainder is fanned.
 */
export function earClip(poly: readonly Vec2[]): Vec2[][] {
  const ring = signedArea(poly) >= 0 ? [...poly] : [...poly].reverse();
  const out: Vec2[][] = [];
  const emit = (a: Vec2, b: Vec2, c: Vec2) => {
    if (orient(a, b, c) > AREA_EPS) out.push([a, b, c]);
  };
  let guard = ring.length * ring.length + 8;
  while (ring.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length] as Vec2;
      const b = ring[i] as Vec2;
      const c = ring[(i + 1) % ring.length] as Vec2;
      const o = orient(a, b, c);
      if (o <= AREA_EPS) {
        if (o >= -AREA_EPS) {
          ring.splice(i, 1); // collinear or duplicate vertex
          clipped = true;
          break;
        }
        continue; // reflex
      }
      let ear = true;
      for (const p of ring) {
        if (p === a || p === b || p === c || same(p, a) || same(p, b) || same(p, c)) continue;
        if (orient(a, b, p) >= 0 && orient(b, c, p) >= 0 && orient(c, a, p) >= 0) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      emit(a, b, c);
      ring.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (ring.length === 3) emit(ring[0] as Vec2, ring[1] as Vec2, ring[2] as Vec2);
  else {
    for (let i = 1; i + 1 < ring.length; i++) emit(ring[0] as Vec2, ring[i] as Vec2, ring[i + 1] as Vec2);
  }
  return out;
}
