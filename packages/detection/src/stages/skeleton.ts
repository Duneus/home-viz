import { notImplemented } from '@hvm/domain';
import type { Mask } from '../types';

const WP = 'WP-04b';

/** Zhang-Suen over a foreground list. */
export const skeletonize: (m: Mask) => Mask = () => notImplemented('skeletonize', WP);
export const pruneSpurs: (skel: Mask, minLengthPx: number) => Mask = () => notImplemented('pruneSpurs', WP);
