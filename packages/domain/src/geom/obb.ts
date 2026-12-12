import { notImplemented } from '../model/errors';
import type { Vec2, Vec3 } from '../model/types';

const WP = 'WP-01';

/** Rotated rectangle: centre, half extents along local x/y and rotation in degrees (plan convention, A§4.3). */
export interface Obb {
  center: Vec2;
  halfW: number;
  halfD: number;
  rotationDeg: number;
}

/** Corner order: local (-hw,-hd), (hw,-hd), (hw,hd), (-hw,hd). */
export const obbCorners: (obb: Obb) => [Vec2, Vec2, Vec2, Vec2] = () => notImplemented('obbCorners', WP);
/** OBB-OBB SAT penetration depth (0 when separated or touching). */
export const obbPenetration: (a: Obb, b: Obb) => number = () => notImplemented('obbPenetration', WP);

/** Oriented 3D box (item-local axes, metres, three.js frame) for picking. */
export interface Obb3 {
  center: Vec3;
  halfSize: Vec3;
  rotationYRad: number;
}
/** Distance along the ray to the first hit, or null. */
export const rayObb3: (origin: Vec3, dir: Vec3, box: Obb3) => number | null = () => notImplemented('rayObb3', WP);
