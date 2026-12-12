import { aggregateOf, type Check, hardFailures, r68Promoted } from './gates';
import { cornerRate, openingRecall, type PlanMetrics } from './metrics';
import type { BenchGroup, FixtureResult } from './runner';
import { REAL_GATE } from './thresholds';

const pct = (v: number | null): string => (v === null ? '-' : `${(v * 100).toFixed(1)}%`);
const GROUP_TITLES: Record<BenchGroup, string> = {
  clean: 'Synthetic clean (R-18, HARD)',
  timing: 'Timing at the 4000 px cap (R-18/N-03, HARD)',
  noisy: 'Synthetic noisy (R-19, HARD on behaviour)',
  report: 'Synthetic outlined / coarse-hatched / light-fill (R-68, report only)',
  real: 'Real plans (R-67)',
};
const GROUP_ORDER: BenchGroup[] = ['clean', 'timing', 'noisy', 'report', 'real'];

const pad = (s: string, n: number): string => (s.length >= n ? s : s + ' '.repeat(n - s.length));

function row(r: FixtureResult, mark: string): string {
  const m = r.metrics;
  return [
    pad(r.id, 28),
    pad(r.threw ? 'THREW' : (r.outcome ?? '-'), 8),
    pad(pct(m.recall), 7),
    pad(pct(m.falsePositive), 7),
    pad(pct(m.thicknessOk), 7),
    pad(`${m.cornersJoined}/${m.cornersTotal}`, 8),
    pad(pct(openingRecall(m)), 7),
    pad(`${r.medianMs.toFixed(0)} ms`, 9),
    mark,
  ].join(' ');
}

const HEADER = `${pad('fixture', 28)} ${pad('outcome', 8)} ${pad('recall', 7)} ${pad('FP', 7)} ${pad('thick', 7)} ${pad('corners', 8)} ${pad('open', 7)} ${pad('time', 9)} floors`;

function aggregateRow(label: string, m: PlanMetrics): string {
  return `${pad(label, 28)} ${pad('', 8)} ${pad(pct(m.recall), 7)} ${pad(pct(m.falsePositive), 7)} ${pad(pct(m.thicknessOk), 7)} ${pad(`${m.cornersJoined}/${m.cornersTotal}`, 8)} ${pad(pct(openingRecall(m)), 7)} (corners ${pct(cornerRate(m))})`;
}

/** Console report: one table per group (per-plan level, then the aggregate), then every failed or missed check. */
export function formatReport(results: readonly FixtureResult[], checks: readonly Check[]): string[] {
  const out: string[] = [];
  const markOf = (r: FixtureResult, gate: Check['gate']): string => {
    const c = checks.find((x) => x.id === r.id && x.gate === gate);
    if (!c) return '';
    const label = c.ok ? 'PASS' : c.mode === 'hard' ? 'FAIL' : c.mode === 'soft' ? 'MISS' : 'note';
    return c.ok ? label : `${label} ${c.message}`;
  };
  for (const g of GROUP_ORDER) {
    const list = results.filter((r) => r.groups.includes(g));
    if (g === 'real' && list.length === 0) {
      out.push(
        '',
        `== ${GROUP_TITLES[g]} ==`,
        `real-plan gate: ${REAL_GATE === 'soft' ? 'SOFT' : 'HARD'} (no samples)`,
      );
      continue;
    }
    if (list.length === 0) continue;
    out.push('', `== ${GROUP_TITLES[g]} ==`, HEADER);
    const gate: Check['gate'] | null =
      g === 'clean' ? 'clean-plan' : g === 'timing' ? 'timing' : g === 'noisy' ? 'noisy' : g === 'real' ? 'real' : null;
    for (const r of list) out.push(row(r, gate ? markOf(r, gate) : ''));
    const agg = aggregateOf(results, g);
    if (agg && g !== 'timing') out.push(aggregateRow(`aggregate (${list.length} plans)`, agg));
    if (g === 'clean') {
      const c = checks.find((x) => x.gate === 'clean-aggregate');
      if (c) out.push(`aggregate gate: ${c.ok ? 'PASS' : `FAIL ${c.message}`}`);
    }
    if (g === 'real') out.push(`real-plan gate: ${REAL_GATE === 'soft' ? 'SOFT' : 'HARD'} (${list.length} plans)`);
  }
  if (r68Promoted(results)) out.push('', 'R-68 would be promoted to Must - tell the coordinator');
  const failed = hardFailures(checks);
  out.push('', failed.length === 0 ? 'bench: all hard gates PASS' : `bench: ${failed.length} hard gate failure(s)`);
  for (const f of failed) out.push(`  FAIL ${f.gate}${f.id ? ` ${f.id}` : ''}: ${f.message}`);
  return out;
}
