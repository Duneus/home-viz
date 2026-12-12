export type Range = readonly [min: number, max: number];

/** Every world x/y lies in [-WORLD_EXTENT_CM, WORLD_EXTENT_CM] (plan §7). */
export const WORLD_EXTENT_CM = 100_000;
/** Numerical floor for a wall's length; tools may enforce a larger UX minimum (e.g. 5 cm). */
export const MIN_WALL_LENGTH_CM = 1;

export const WALL_THICKNESS_RANGE: Range = [2, 100];
export const WALL_HEIGHT_RANGE: Range = [50, 500];

export const ITEM_NAME_LENGTH_RANGE: Range = [1, 80];
export const ITEM_WIDTH_RANGE: Range = [10, 2000];
export const ITEM_DEPTH_RANGE: Range = [10, 2000];
export const ITEM_HEIGHT_RANGE: Range = [1, 500];
export const ITEM_ELEVATION_RANGE: Range = [0, 300];

/** rotationDeg is in [0, 360). */
export const ROTATION_DEG_RANGE: Range = [0, 360];
/** dominantAngleDeg is in [0, 90). */
export const DOMINANT_ANGLE_DEG_RANGE: Range = [0, 90];

export const PROJECT_NAME_LENGTH_RANGE: Range = [1, 80];
export const LAYOUT_NAME_LENGTH_RANGE: Range = [1, 80];

/** Opening geometry bounds (R-24, R-25 live in walls/constants.ts; these are the schema bounds). */
export const OPENING_HEIGHT_RANGE: Range = [1, 500];
export const OPENING_SILL_RANGE: Range = [0, 500];

export const PLAN_OPACITY_RANGE: Range = [0, 1];
export const SPLIT_RATIO_RANGE: Range = [0, 1];

export function inRange(v: number, range: Range): boolean {
  return v >= range[0] && v <= range[1];
}
