import { notImplemented, type Opening, type Wall } from '@hvm/domain';
import type { DetectionResult } from './types';

/**
 * R-20. 1) drop proposals whose centre-line lies within max(T/2, 5 cm) of an existing wall over >= 50 % of length;
 * 2) JOIN RADIUS = max(T, 15 cm): each surviving endpoint within that radius of an existing endpoint is moved to
 * EXACTLY that endpoint's coordinates (node); else within that radius of an existing centre-line interior it is
 * extended/trimmed along its own direction to the intersection with that centre-line (tee, exact projection).
 * Existing walls are never moved; 3) re-derive dangling flags. Pure and cheap: also run on the main thread at
 * Accept (A§7.10).
 */
export const filterAgainstExisting: (
  result: DetectionResult,
  existing: { walls: Wall[]; openings: Opening[] },
) => DetectionResult = () => notImplemented('filterAgainstExisting', 'WP-04b');
