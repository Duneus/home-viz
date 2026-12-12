import type { SynthOptions, SynthVariant } from './types';

const seeds = (variant: SynthVariant, from: number, count: number): SynthOptions[] =>
  Array.from({ length: count }, (_, i) => ({ seed: from + i, variant }));

/**
 * 2 plans (one filled, one fine-hatched) whose working image hits the 4000 px cap: a 60 x 40 m multi-unit floor at
 * 1.5 cm/px.
 */
export const TIMING_SET: readonly SynthOptions[] = [
  { seed: 101, variant: 'clean-filled', cmPerPx: 1.5, longSidePx: 4000 },
  { seed: 102, variant: 'clean-hatched-fine', cmPerPx: 1.5, longSidePx: 4000 },
];

/** 10 clean filled + 8 fine-hatched + 6 shaded-touching, plus TIMING_SET (26 plans). */
export const GATED_SET: readonly SynthOptions[] = [
  ...seeds('clean-filled', 1, 10),
  ...seeds('clean-hatched-fine', 1, 8),
  ...seeds('shaded-touching', 1, 6),
  ...TIMING_SET,
];

const noise = (rotateDeg: number, gaussianSigma: number, blurPx: number) => ({ rotateDeg, gaussianSigma, blurPx });

/** 11 noisy plans (rotation 0-3 degrees, Gaussian noise, blur; tools/ adds JPEG q=60), one at the 4000 px cap. */
export const NOISY_SET: readonly SynthOptions[] = [
  { seed: 201, variant: 'clean-filled', noisy: noise(1.0, 6, 0.7) },
  { seed: 202, variant: 'clean-filled', noisy: noise(-2.0, 10, 1.0) },
  { seed: 203, variant: 'clean-filled', noisy: noise(3.0, 8, 0.8) },
  { seed: 204, variant: 'clean-filled', noisy: noise(0.5, 12, 1.2) },
  { seed: 205, variant: 'clean-hatched-fine', cmPerPx: 1.2, noisy: noise(-1.5, 6, 0.6) },
  { seed: 206, variant: 'clean-hatched-fine', cmPerPx: 1.0, noisy: noise(2.5, 8, 0.8) },
  { seed: 207, variant: 'shaded-touching', noisy: noise(-1.0, 8, 0.8) },
  { seed: 208, variant: 'shaded-touching', noisy: noise(2.0, 12, 1.2) },
  { seed: 209, variant: 'light-fill', noisy: noise(-3.0, 10, 1.0) },
  { seed: 210, variant: 'clean-filled', cmPerPx: 1.0, noisy: noise(1.5, 14, 1.5) },
  { seed: 211, variant: 'clean-filled', cmPerPx: 1.5, longSidePx: 4000, noisy: noise(-2.0, 8, 0.8) },
];

/** 6 outlined + 6 coarsely hatched + 4 light-fill. Reported only (R-68). */
export const REPORT_SET: readonly SynthOptions[] = [
  ...seeds('outlined', 301, 6),
  ...seeds('hatched-coarse', 401, 6),
  ...seeds('light-fill', 501, 4),
];
