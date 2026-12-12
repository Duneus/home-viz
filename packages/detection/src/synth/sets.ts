import type { SynthOptions } from './types';

// WP-04a fills the four sets below. Empty until then.

/** >= 20 clean filled + fine-hatched, >= 5 shaded-touching, incl. TIMING_SET. */
export const GATED_SET: readonly SynthOptions[] = [];
/** >= 2 (one filled, one fine-hatched) whose working image hits the 4000 px cap, e.g. a 60 x 40 m floor at 1.5 cm/px. */
export const TIMING_SET: readonly SynthOptions[] = [];
/** >= 10, incl. >= 1 at the 4000 px cap. */
export const NOISY_SET: readonly SynthOptions[] = [];
/** >= 5 outlined + >= 5 hatched-coarse (+ light-fill). */
export const REPORT_SET: readonly SynthOptions[] = [];
