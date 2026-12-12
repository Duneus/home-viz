import { notImplemented } from '@hvm/domain';
import type { FloatField, Mask } from '../types';

/** Exact Euclidean distance transform (Felzenszwalb-Huttenlocher): distance to the nearest pixel NOT equal to `of`. */
export const edt: (mask: Mask, of: 0 | 1) => FloatField = () => notImplemented('edt', 'WP-04b');
