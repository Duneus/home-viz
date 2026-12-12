import {
  type Camera3D,
  footprintCorners,
  type Id,
  type Placement,
  type Vec3,
  type Wall,
  type WallGeometry,
} from '@hvm/domain';

/** Vertical field of view of the scene camera (A§7.8). */
export const CAMERA_FOV_DEG = 50;
/** Used when the canvas size is unknown (the 3D view is not mounted). */
export const DEFAULT_ASPECT = 16 / 10;
/** Orbit limits (R-55): never closer than 0.5 m, never below the floor. */
export const MIN_ORBIT_DISTANCE_M = 0.5;
export const MAX_POLAR_ANGLE = Math.PI / 2 - 0.03;

export type PresetKind = 'top' | 'iso' | 'fit';

/** Axis-aligned box in scene units (metres, Y up). */
export interface Bounds3 {
  min: Vec3;
  max: Vec3;
}

/** What an empty plan frames: a 6 x 4 m room. */
const EMPTY_BOUNDS: Bounds3 = { min: [0, 0, 0], max: [6, 2.6, 4] };
/** Isometric view: azimuth from +z toward +x, elevation above the floor. Looks at the plan from its lower right. */
const ISO_AZIMUTH_DEG = 32;
const ISO_ELEVATION_DEG = 36;
/** Breathing room around the framed box. */
const FIT_MARGIN = 1.2;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Walls and the active layout's items as a box in metres (plan cm -> x/100, height/100, y/100). */
export function sceneBounds(
  geo: WallGeometry,
  walls: Readonly<Record<Id, Wall>>,
  placements: readonly Placement[],
): Bounds3 {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let maxY = 0;
  if (geo.bounds) {
    minX = geo.bounds.min.x;
    minZ = geo.bounds.min.y;
    maxX = geo.bounds.max.x;
    maxZ = geo.bounds.max.y;
    // walls shorter than 1 cm have no solid (WP-01) and are not drawn
    for (const id of Object.keys(geo.solids)) maxY = Math.max(maxY, walls[id]?.heightCm ?? 0);
  }
  for (const p of placements) {
    for (const c of footprintCorners(p, { xCm: p.xCm, yCm: p.yCm, rotationDeg: p.rotationDeg })) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minZ = Math.min(minZ, c.y);
      maxZ = Math.max(maxZ, c.y);
    }
    maxY = Math.max(maxY, p.elevationCm + p.heightCm);
  }
  if (!Number.isFinite(minX)) return EMPTY_BOUNDS;
  return {
    min: [minX / 100, 0, minZ / 100],
    max: [maxX / 100, Math.max(maxY / 100, 0.5), maxZ / 100],
  };
}

const centreOf = (b: Bounds3): Vec3 => [
  (b.min[0] + b.max[0]) / 2,
  (b.min[1] + b.max[1]) / 2,
  (b.min[2] + b.max[2]) / 2,
];

/** Radius of the sphere around the box (used to size the shadow frustum and the far plane). */
export const boundsRadius = (b: Bounds3): number =>
  Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;

type V3 = readonly [number, number, number];
const sub = (a: V3, b: V3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a: V3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Smallest distance from `target`, looking along `-dir` (the camera sits at `target + dir * d`), at which every
 * corner of the box is inside the frustum (exact for a perspective camera, no sphere over-estimate).
 */
function fitDistance(b: Bounds3, target: V3, dir: V3, fovDeg: number, aspect: number): number {
  const tanV = Math.tan(rad(fovDeg) / 2);
  const tanH = tanV * aspect;
  const forward = normalize([-dir[0], -dir[1], -dir[2]]);
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  let d = MIN_ORBIT_DISTANCE_M;
  for (const x of [b.min[0], b.max[0]]) {
    for (const y of [b.min[1], b.max[1]]) {
      for (const z of [b.min[2], b.max[2]]) {
        const v = sub([x, y, z], target);
        const depth = dot(v, forward); // positive = farther from the camera than the target
        d = Math.max(d, Math.abs(dot(v, right)) / tanH - depth, Math.abs(dot(v, up)) / tanV - depth);
      }
    }
  }
  return d * FIT_MARGIN;
}

/** Unit vector from the target toward the camera for the isometric view. */
export function isoDirection(): Vec3 {
  const az = rad(ISO_AZIMUTH_DEG);
  const el = rad(ISO_ELEVATION_DEG);
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

/** A hair off vertical so that screen-up is -Z (matching the 2D view) instead of undefined. */
const TOP_DIRECTION: Vec3 = normalize([0, 1, 0.001]);

export interface PresetView {
  fovDeg: number;
  aspect: number;
  /** Unit vector target -> camera of the current view; "Fit" keeps this direction. */
  currentDirection?: Vec3;
}

/**
 * The camera for a preset (R-55): `top` looks straight down with screen-up = -Z, `iso` is the default isometric
 * view, `fit` re-frames the plan from the current direction.
 */
export function presetCamera(kind: PresetKind, bounds: Bounds3, view: PresetView): Camera3D {
  const c = centreOf(bounds);
  const dir =
    kind === 'top' ? TOP_DIRECTION : kind === 'fit' && view.currentDirection ? view.currentDirection : isoDirection();
  const target: Vec3 = kind === 'top' ? [c[0], 0, c[2]] : [c[0], Math.min(c[1], 1.2), c[2]];
  const d = fitDistance(bounds, target, dir, view.fovDeg, view.aspect);
  return {
    target,
    position: [target[0] + dir[0] * d, target[1] + dir[1] * d, target[2] + dir[2] * d],
  };
}

/** Unit vector from `camera.target` toward `camera.position`, or null when they coincide. */
export function directionOf(camera: Camera3D): Vec3 | null {
  const v = sub(camera.position, camera.target);
  return Math.hypot(v[0], v[1], v[2]) < 1e-6 ? null : normalize(v);
}
