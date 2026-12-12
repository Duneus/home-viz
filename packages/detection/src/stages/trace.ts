import { notImplemented, type Vec2 } from '@hvm/domain';
import type { Mask } from '../types';

/** work px */
export interface Polyline {
  points: Vec2[];
}
/** Between junction/end pixels. */
export const traceSkeleton: (skel: Mask) => Polyline[] = () => notImplemented('traceSkeleton', 'WP-04b');
