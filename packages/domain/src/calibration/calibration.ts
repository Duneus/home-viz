import type { Calibration, Vec2 } from '../model/types';

/** R-12: a reference line shorter than this many raster px warns. */
export const SHORT_LINE_PX = 50;
/** R-12: a plan whose longest side is outside this many cm warns "Unusual scale". */
export const UNUSUAL_EXTENT_CM = { min: 200, max: 10_000 } as const;

/** Raster px between the two calibration points. */
export const calibrationLinePx = (cal: Pick<Calibration, 'p1' | 'p2'>): number =>
  Math.hypot(cal.p2.x - cal.p1.x, cal.p2.y - cal.p1.y);

/** cm per working-raster px: `lengthCm / |p2 - p1|`. Infinite for a zero-length line (`setCalibration` rejects those). */
export const cmPerPx = (cal: Calibration): number => cal.lengthCm / calibrationLinePx(cal);

/** Raster px -> world cm (about the origin). */
export const rasterToWorld = (p: Vec2, s: number): Vec2 => ({ x: p.x * s, y: p.y * s });
/** World cm -> raster px. */
export const worldToRaster = (p: Vec2, s: number): Vec2 => ({ x: p.x / s, y: p.y / s });

export type CalibrationWarning = 'short-line' | 'unusual-scale';

/** R-12: a line under 50 px, and a plan whose longest side would be under 200 cm or over 10 000 cm. */
export function calibrationWarnings(
  cal: Calibration,
  raster: { widthPx: number; heightPx: number },
): CalibrationWarning[] {
  const warnings: CalibrationWarning[] = [];
  if (calibrationLinePx(cal) < SHORT_LINE_PX) warnings.push('short-line');
  const extentCm = Math.max(raster.widthPx, raster.heightPx) * cmPerPx(cal);
  if (extentCm < UNUSUAL_EXTENT_CM.min || extentCm > UNUSUAL_EXTENT_CM.max) warnings.push('unusual-scale');
  return warnings;
}

/** 'grows by 7.3 %' / 'shrinks by 2.0 %' (one decimal); 'stays the same' when it rounds to 0.0 %. */
export function rescalePercentLabel(k: number): string {
  const percent = Math.abs(k - 1) * 100;
  if (percent.toFixed(1) === '0.0') return 'stays the same';
  return `${k > 1 ? 'grows' : 'shrinks'} by ${percent.toFixed(1)} %`;
}
