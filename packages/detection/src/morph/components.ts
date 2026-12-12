import { notImplemented, type RectPx } from '@hvm/domain';
import type { Mask } from '../types';

export const components: (m: Mask) => { labels: Int32Array; count: number; bbox: RectPx[]; area: number[] } = () =>
  notImplemented('components', 'WP-04b');
