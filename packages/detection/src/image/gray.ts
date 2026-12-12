import { notImplemented } from '@hvm/domain';
import type { GrayImage, RgbaImage } from '../types';

/** Luma, alpha flattened onto white. */
export const toGray: (img: RgbaImage) => GrayImage = () => notImplemented('toGray', 'WP-04b');
