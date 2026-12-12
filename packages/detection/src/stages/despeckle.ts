import { notImplemented } from '@hvm/domain';
import type { Mask } from '../types';

/** §4.1 5 */
export const despeckle: (m: Mask, cmPerWorkPx: number, minThicknessCm: number) => Mask = () =>
  notImplemented('despeckle', 'WP-04b');
