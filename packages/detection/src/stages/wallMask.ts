import { notImplemented } from '@hvm/domain';
import type { Mask } from '../types';

/** Opening + white top-hat (§4.2). */
export const buildWallMask: (
  m: Mask,
  cmPerWorkPx: number,
  t: { minCm: number; maxCm: number },
) => { mask: Mask; overThickRemovedFraction: number } = () => notImplemented('buildWallMask', 'WP-04b');
