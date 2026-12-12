import type { FloatField, Mask } from '../types';

/**
 * Wall thickness (px) from the distance to the nearest background pixel centre. For a band W px wide the centre
 * pixel reads (W + 1) / 2, so the plain 2 x DT of §4.2 overshoots by 1 for odd and 0 for even W; subtracting half a
 * pixel balances both parities.
 */
export const thicknessFromDt = (dt: number): number => Math.max(0, 2 * dt - 0.5);

/** Mode of the skeleton's thickness (1 px bins), refined to the median of the winning bin. 0 when empty. */
export function typicalThicknessPx(wallMask: Mask, skeleton: Mask, dt: FloatField): number {
  const bins = new Map<number, number[]>();
  for (let i = 0; i < skeleton.data.length; i++) {
    if (skeleton.data[i] !== 1 || wallMask.data[i] !== 1) continue;
    const t = thicknessFromDt(dt.data[i] as number);
    const key = Math.round(t);
    const bin = bins.get(key);
    if (bin) bin.push(t);
    else bins.set(key, [t]);
  }
  let best: number[] | null = null;
  for (const bin of bins.values()) if (!best || bin.length > best.length) best = bin;
  if (!best) return 0;
  best.sort((a, b) => a - b);
  return best[best.length >> 1] as number;
}
