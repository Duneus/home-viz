import type { Vec2, Vec3 } from '../model/types';
import { convexOverlapDepth } from './polygon';
import { rotateDeg } from './vec';

/** Rotated rectangle: centre, half extents along local x/y and rotation in degrees (plan convention, A§4.3). */
export interface Obb {
  center: Vec2;
  halfW: number;
  halfD: number;
  rotationDeg: number;
}

/** Corner order: local (-hw,-hd), (hw,-hd), (hw,hd), (-hw,hd). */
export function obbCorners(obb: Obb): [Vec2, Vec2, Vec2, Vec2] {
  const { halfW: hw, halfD: hd, center } = obb;
  const at = (x: number, y: number): Vec2 => {
    const r = rotateDeg({ x, y }, obb.rotationDeg);
    return { x: center.x + r.x, y: center.y + r.y };
  };
  return [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
}

/** OBB-OBB SAT penetration depth (0 when separated or touching). */
export const obbPenetration = (a: Obb, b: Obb): number => convexOverlapDepth(obbCorners(a), obbCorners(b));

/** Oriented 3D box (item-local axes, metres, three.js frame) for picking. */
export interface Obb3 {
  center: Vec3;
  halfSize: Vec3;
  rotationYRad: number;
}

/**
 * Distance along the ray to the first hit, or null. `rotationYRad` is three.js `rotation.y`, so the box is
 * rotated by R_y(r) = [[cos, 0, sin], [0, 1, 0], [-sin, 0, cos]]. A ray starting inside the box returns 0.
 */
export function rayObb3(origin: Vec3, dir: Vec3, box: Obb3): number | null {
  const dl = Math.hypot(dir[0], dir[1], dir[2]);
  if (!(dl > 0)) return null;
  const c = Math.cos(box.rotationYRad);
  const s = Math.sin(box.rotationYRad);
  // world -> local is R_y(-r): x' = c*x - s*z, z' = s*x + c*z
  const ox = origin[0] - box.center[0];
  const oy = origin[1] - box.center[1];
  const oz = origin[2] - box.center[2];
  const o: Vec3 = [c * ox - s * oz, oy, s * ox + c * oz];
  const d: Vec3 = [(c * dir[0] - s * dir[2]) / dl, dir[1] / dl, (s * dir[0] + c * dir[2]) / dl];
  let tMin = Number.NEGATIVE_INFINITY;
  let tMax = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number;
    const di = d[i] as number;
    const h = box.halfSize[i] as number;
    if (Math.abs(di) < 1e-12) {
      if (oi < -h || oi > h) return null;
      continue;
    }
    let t0 = (-h - oi) / di;
    let t1 = (h - oi) / di;
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return null;
  }
  if (tMax < 0) return null;
  return Math.max(tMin, 0);
}
