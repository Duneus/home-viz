/** Making the real-plan gate hard is a one-line flip here once the user supplies plans (R-67). */
export const REAL_GATE: 'soft' | 'hard' = 'soft';

/** R-18 aggregate gate on the synthetic clean sets (micro-averaged). Initial values: tune, but keep gating. */
export const CLEAN_AGGREGATE = { recall: 0.9, falsePositive: 0.1, thicknessOk: 0.9, corners: 0.85 } as const;
/** R-18 floors every single clean plan must reach. */
export const CLEAN_PER_PLAN = { recall: 0.8, falsePositive: 0.2 } as const;
/** R-18 / N-03: median of 3 runs of a plan at the 4000 px working cap, times HVM_BENCH_TIME_FACTOR. */
export const TIMING_LIMIT_MS = 5000;
export const TIMING_RUNS = 3;
/** R-19: noisy plans must finish within this, times HVM_BENCH_TIME_FACTOR. */
export const NOISY_LIMIT_MS = 10000;
/** R-19 target, printed not gated. */
export const NOISY_RECALL_TARGET = 0.6;
/** R-67 real-plan targets (soft unless REAL_GATE is flipped). */
export const REAL_TARGET = { recall: 0.8, falsePositive: 0.15 } as const;
