const MIN_TOLERANCE_CM = 2;
const MAX_TOLERANCE_CM = 30;

/** R-42: `clamp(px * cm/px, 2, 30)`. A non-finite input gives the minimum. */
export function snapToleranceCm(screenPx: number, cmPerScreenPx: number): number {
  const cm = screenPx * cmPerScreenPx;
  if (!Number.isFinite(cm)) return MIN_TOLERANCE_CM;
  return Math.min(MAX_TOLERANCE_CM, Math.max(MIN_TOLERANCE_CM, cm));
}
