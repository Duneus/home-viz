import { aggregateMetrics, cornerRate, type PlanMetrics } from './metrics';
import type { FixtureResult } from './runner';
import {
  CLEAN_AGGREGATE,
  CLEAN_PER_PLAN,
  NOISY_LIMIT_MS,
  NOISY_RECALL_TARGET,
  REAL_GATE,
  REAL_TARGET,
  TIMING_LIMIT_MS,
} from './thresholds';

export type GateMode = 'hard' | 'soft' | 'report';
export interface Check {
  gate: 'clean-aggregate' | 'clean-plan' | 'timing' | 'noisy' | 'real';
  id?: string;
  mode: GateMode;
  ok: boolean;
  message: string;
}

export interface GateOptions {
  /** HVM_BENCH_TIME_FACTOR */
  timeFactor: number;
  /** override for tests; defaults to REAL_GATE */
  realGate?: 'soft' | 'hard';
}

const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;
const inGroup = (r: FixtureResult, g: FixtureResult['groups'][number]): boolean => r.groups.includes(g);

export function aggregateOf(
  results: readonly FixtureResult[],
  group: FixtureResult['groups'][number],
): PlanMetrics | null {
  const list = results.filter((r) => inGroup(r, group));
  return list.length ? aggregateMetrics(list.map((r) => r.metrics)) : null;
}

/** Applies the A§9.4 gates. Only checks with mode 'hard' (and a false `ok`) fail the bench run. */
export function evaluateGates(results: readonly FixtureResult[], opts: GateOptions): Check[] {
  const checks: Check[] = [];
  const realMode = opts.realGate ?? REAL_GATE;

  // Synthetic clean (R-18): per plan floors, then the micro-averaged aggregate.
  const clean = results.filter((r) => inGroup(r, 'clean'));
  for (const r of clean) {
    const m = r.metrics;
    const problems: string[] = [];
    if (r.threw) problems.push(`threw: ${r.threw}`);
    if (r.outcome === 'failed') problems.push(`outcome failed (${r.failureReason})`);
    if (m.recall < CLEAN_PER_PLAN.recall) problems.push(`recall ${pct(m.recall)} < ${pct(CLEAN_PER_PLAN.recall)}`);
    if (m.falsePositive > CLEAN_PER_PLAN.falsePositive)
      problems.push(`FP ${pct(m.falsePositive)} > ${pct(CLEAN_PER_PLAN.falsePositive)}`);
    checks.push({
      gate: 'clean-plan',
      id: r.id,
      mode: 'hard',
      ok: problems.length === 0,
      message: problems.join('; ') || 'ok',
    });
  }
  const agg = aggregateOf(results, 'clean');
  if (agg) {
    const problems: string[] = [];
    if (agg.recall < CLEAN_AGGREGATE.recall)
      problems.push(`recall ${pct(agg.recall)} < ${pct(CLEAN_AGGREGATE.recall)}`);
    if (agg.falsePositive > CLEAN_AGGREGATE.falsePositive)
      problems.push(`FP ${pct(agg.falsePositive)} > ${pct(CLEAN_AGGREGATE.falsePositive)}`);
    if (agg.thicknessOk < CLEAN_AGGREGATE.thicknessOk)
      problems.push(`thickness ${pct(agg.thicknessOk)} < ${pct(CLEAN_AGGREGATE.thicknessOk)}`);
    if (cornerRate(agg) < CLEAN_AGGREGATE.corners)
      problems.push(`corners ${pct(cornerRate(agg))} < ${pct(CLEAN_AGGREGATE.corners)}`);
    checks.push({
      gate: 'clean-aggregate',
      mode: 'hard',
      ok: problems.length === 0,
      message: problems.join('; ') || 'ok',
    });
  }

  // Timing (R-18 / N-03).
  for (const r of results.filter((x) => inGroup(x, 'timing'))) {
    const limit = TIMING_LIMIT_MS * opts.timeFactor;
    const ok = !r.threw && r.medianMs <= limit;
    checks.push({
      gate: 'timing',
      id: r.id,
      mode: 'hard',
      ok,
      message: r.threw
        ? `threw: ${r.threw}`
        : `median of ${r.timesMs.length} = ${r.medianMs.toFixed(0)} ms (limit ${limit} ms)`,
    });
  }

  // Noisy (R-19): behaviour only.
  for (const r of results.filter((x) => inGroup(x, 'noisy'))) {
    const limit = NOISY_LIMIT_MS * opts.timeFactor;
    const problems: string[] = [];
    if (r.threw) problems.push(`threw: ${r.threw}`);
    if (r.medianMs > limit) problems.push(`${r.medianMs.toFixed(0)} ms > ${limit} ms`);
    if (r.outcome === 'failed' && !(r.suggestions.length > 0 && r.suggestions.includes('draw-manually')))
      problems.push(`failed without a 'draw-manually' suggestion (${r.suggestions.join(',') || 'none'})`);
    const note =
      r.outcome !== 'failed' && r.outcome !== null && r.metrics.recall < NOISY_RECALL_TARGET
        ? ` (recall ${pct(r.metrics.recall)} below the ${pct(NOISY_RECALL_TARGET)} target, not gated)`
        : '';
    checks.push({
      gate: 'noisy',
      id: r.id,
      mode: 'hard',
      ok: problems.length === 0,
      message: (problems.join('; ') || 'ok') + note,
    });
  }

  // Real plans (R-67): soft unless REAL_GATE is flipped.
  for (const r of results.filter((x) => inGroup(x, 'real'))) {
    const problems: string[] = [];
    if (r.threw) problems.push(`threw: ${r.threw}`);
    if (r.outcome === 'failed') problems.push('outcome failed');
    if (r.tags.includes('clean')) {
      if (r.metrics.recall < REAL_TARGET.recall)
        problems.push(`recall ${pct(r.metrics.recall)} < ${pct(REAL_TARGET.recall)}`);
      if (r.metrics.falsePositive > REAL_TARGET.falsePositive)
        problems.push(`FP ${pct(r.metrics.falsePositive)} > ${pct(REAL_TARGET.falsePositive)}`);
    }
    checks.push({
      gate: 'real',
      id: r.id,
      mode: realMode,
      ok: problems.length === 0,
      message: problems.join('; ') || 'ok',
    });
  }
  return checks;
}

export const hardFailures = (checks: readonly Check[]): Check[] => checks.filter((c) => c.mode === 'hard' && !c.ok);

/** Real plans tagged outlined / hatched-coarse promote R-68 to Must (plan R-68). */
export const r68Promoted = (results: readonly FixtureResult[]): boolean =>
  results.some((r) => inGroup(r, 'real') && (r.tags.includes('outlined') || r.tags.includes('hatched-coarse')));
