import { notImplemented } from '../model/errors';
import type { Calibration, ProjectDoc } from '../model/types';
import type { StructureReport } from './walls';

const WP = 'WP-10c';

export interface RescaleReport extends StructureReport {
  k: number;
}

/**
 * R-13, one rule: walls (endpoints, thickness), opening offsets/widths, default thickness and placement x/y in
 * EVERY layout scale by k about the origin; heights, sills, elevations and W x D x H never scale; then thickness
 * clamp [2, 100], delete walls shorter than MIN_WALL_LENGTH_CM (with their openings, reported in droppedWallIds)
 * and refitOpenings. Throws DomainError('OUT_OF_WORLD') - and changes nothing - if any scaled coordinate would
 * leave +-WORLD_EXTENT_CM.
 */
export const rescaleDocument: (doc: ProjectDoc, k: number) => RescaleReport = () =>
  notImplemented('rescaleDocument', WP);
/** Op: sets calibration; if one existed, rescales with k = s_new / s_old and returns the report. */
export const setCalibration: (doc: ProjectDoc, cal: Calibration) => RescaleReport | null = () =>
  notImplemented('setCalibration', WP);
