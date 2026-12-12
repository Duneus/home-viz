import { notImplemented } from '@hvm/domain';
import type { FloatField, Mask } from '../types';

/** Mode of 2*DT. */
export const typicalThicknessPx: (wallMask: Mask, skeleton: Mask, dt: FloatField) => number = () =>
  notImplemented('typicalThicknessPx', 'WP-04b');
