import { notImplemented } from '@hvm/domain';
import type { Mask } from '../types';

/** Closing with diameter about 3 cm (§4.1 4). */
export const consolidateFineHatch: (m: Mask, cmPerWorkPx: number) => Mask = () =>
  notImplemented('consolidateFineHatch', 'WP-04b');
