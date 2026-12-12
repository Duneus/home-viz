import { closeDisk } from '../morph';
import type { Mask } from '../types';

/** Closing diameter in cm: just enough to fuse hatch strokes spaced <= 3 cm apart (§4.1 4). */
export const CONSOLIDATE_DIAMETER_CM = 3;

/**
 * Morphological closing with a disk of 3 cm diameter (radius 1 px at the 1.5 cm/px working resolution) so that
 * finely hatched walls become solid before thin-stroke removal. Deliberately not larger: at 10-15 cm it would fuse
 * text, dimension lines and furniture symbols into wall-thick blobs. The size is physical, not "at least 1 px": on a
 * coarse scan (2.3 cm/px) radius 1 would be 2.3 cm and fuse double furniture outlines 3 px apart into a fake wall,
 * and 3 cm hatch is already below one pixel pitch there, so the radius falls below 1 and the closing does nothing.
 */
export function consolidateFineHatch(m: Mask, cmPerWorkPx: number): Mask {
  // the epsilon keeps radius 1 from rounding to 0.9999999 at exactly 1.5 cm/px (4-neighbours are at distance 1)
  return closeDisk(m, CONSOLIDATE_DIAMETER_CM / 2 / cmPerWorkPx + 1e-6);
}
