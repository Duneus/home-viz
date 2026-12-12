import { DomainError } from '../model/errors';
import {
  DOMINANT_ANGLE_DEG_RANGE,
  inRange,
  PLAN_OPACITY_RANGE,
  WALL_HEIGHT_RANGE,
  WALL_THICKNESS_RANGE,
} from '../model/limits';
import type { ProjectDoc, ProjectSettings } from '../model/types';

const isNumberIn = (range: readonly [number, number]) => (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && inRange(v, range);
const isBoolean = (v: unknown) => typeof v === 'boolean';

/** One validator per setting; the keys are the whole of `ProjectSettings` (the compiler enforces it). */
const VALID: { [K in keyof ProjectSettings]: (v: unknown) => boolean } = {
  defaultWallHeightCm: isNumberIn(WALL_HEIGHT_RANGE),
  defaultWallThicknessCm: isNumberIn(WALL_THICKNESS_RANGE),
  dominantAngleDeg: (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= DOMINANT_ANGLE_DEG_RANGE[0] && v < DOMINANT_ANGLE_DEG_RANGE[1],
  firstDetectionAccepted: isBoolean,
  floorColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v),
  floorShowsPlan: isBoolean,
  planOpacitySetup: isNumberIn(PLAN_OPACITY_RANGE),
  planOpacityFurnish: isNumberIn(PLAN_OPACITY_RANGE),
  shadows: isBoolean,
  cutaway: isBoolean,
};

/**
 * Applies the given project settings. Every value is validated first (INVALID_ARGUMENT, nothing written). Changing
 * defaultWallHeightCm affects new walls only (R-22); `applyHeightToAllWalls` is the separate action.
 */
export function updateSettings(doc: ProjectDoc, patch: Partial<ProjectSettings>): void {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  for (const [key, value] of entries) {
    const valid = Object.hasOwn(VALID, key) ? (VALID as Record<string, (v: unknown) => boolean>)[key] : undefined;
    if (!valid) throw new DomainError('INVALID_ARGUMENT', `unknown setting ${key}`);
    if (!valid(value)) throw new DomainError('INVALID_ARGUMENT', `invalid value for ${key}`);
  }
  for (const [key, value] of entries) (doc.settings as unknown as Record<string, unknown>)[key] = value;
}
