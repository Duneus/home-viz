import { notImplemented } from '@hvm/domain';
import type { GrayImage, Mask } from '../types';

/** Degrees in [0, 90). */
export const dominantOrientation: (gray: GrayImage, mask: Mask) => number = () =>
  notImplemented('dominantOrientation', 'WP-04b');
