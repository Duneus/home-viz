import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

/** Positive for counter-clockwise in plan coordinates as defined by the shoelace formula. */
export const signedArea: (poly: readonly Vec2[]) => number = () => notImplemented('signedArea', WP);
export const centroid: (poly: readonly Vec2[]) => Vec2 = () => notImplemented('centroid', WP);
export const pointInPolygon: (pt: Vec2, poly: readonly Vec2[]) => boolean = () => notImplemented('pointInPolygon', WP);
/** Clips a convex polygon to the half-plane { p : dot(p - point, normal) >= 0 }. */
export const clipConvexByHalfPlane: (poly: readonly Vec2[], point: Vec2, normal: Vec2) => Vec2[] = () =>
  notImplemented('clipConvexByHalfPlane', WP);
/** Clips a convex polygon to the slab between two parallel lines perpendicular to `dir` at s0 and s1. */
export const clipConvexBySlab: (poly: readonly Vec2[], origin: Vec2, dir: Vec2, s0: number, s1: number) => Vec2[] =
  () => notImplemented('clipConvexBySlab', WP);
/** Penetration depth of two convex polygons by SAT (0 when separated or touching). */
export const convexOverlapDepth: (a: readonly Vec2[], b: readonly Vec2[]) => number = () =>
  notImplemented('convexOverlapDepth', WP);
