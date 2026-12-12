import { notImplemented } from '@hvm/domain';
import type { RgbaImage } from '../types';

/** Area-average; 1.5 cm/px; never upscale; cap 4000 px. */
export const resampleToWorking: (
  img: RgbaImage,
  cmPerPx: number,
  opts?: { targetCmPerPx?: number; maxSide?: number },
) => { image: RgbaImage; cmPerWorkPx: number } = () => notImplemented('resampleToWorking', 'WP-04b');
