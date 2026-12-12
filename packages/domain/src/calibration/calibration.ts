import { notImplemented } from '../model/errors';
import type { Calibration, Vec2 } from '../model/types';

const WP = 'WP-10c';

/** lengthCm / |p2 - p1| */
export const cmPerPx: (cal: Calibration) => number = () => notImplemented('cmPerPx', WP);
/** (u*s, v*s) */
export const rasterToWorld: (p: Vec2, s: number) => Vec2 = () => notImplemented('rasterToWorld', WP);
export const worldToRaster: (p: Vec2, s: number) => Vec2 = () => notImplemented('worldToRaster', WP);

export type CalibrationWarning = 'short-line' | 'unusual-scale'; // R-12: < 50 px; extent < 200 or > 10 000 cm
export const calibrationWarnings: (
  cal: Calibration,
  raster: { widthPx: number; heightPx: number },
) => CalibrationWarning[] = () => notImplemented('calibrationWarnings', WP);

/** 'grows by 7.3 %' / 'shrinks by 2.0 %' */
export const rescalePercentLabel: (k: number) => string = () => notImplemented('rescalePercentLabel', WP);
