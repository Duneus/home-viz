import { closeDisk } from '../morph';
import type { Mask } from '../types';

/** Closing diameter in cm: just enough to fuse hatch strokes spaced <= 3 cm apart (§4.1 4). */
export const CONSOLIDATE_DIAMETER_CM = 3;

/**
 * Morphological closing with a disk of about 3 cm (2 working px at 1.5 cm/px, never less than radius 1) so that
 * finely hatched walls become solid before thin-stroke removal. Deliberately not larger: at 10-15 cm it would fuse
 * text, dimension lines and furniture symbols into wall-thick blobs.
 */
export function consolidateFineHatch(m: Mask, cmPerWorkPx: number): Mask {
  return closeDisk(m, Math.max(1, Math.round(CONSOLIDATE_DIAMETER_CM / cmPerWorkPx / 2)));
}
