import { type DetectionParams, notImplemented } from '@hvm/domain';
import type { Mask, RgbaImage } from '../types';

/** §4.1 2-3 */
export const binarize: (
  img: RgbaImage,
  p: Pick<DetectionParams, 'colorSamples' | 'sensitivity'>,
) => { mask: Mask; method: 'otsu' | 'sauvola' | 'color'; bimodality: number } = () =>
  notImplemented('binarize', 'WP-04b');
