import { describe, expect, it } from 'vitest';
import {
  type BenchFixture,
  type BenchGroup,
  type Detector,
  evaluateGates,
  type FixtureResult,
  formatReport,
  hardFailures,
  makeOracleDetector,
  resultOf,
  runFixture,
} from '../src/bench';
import { generatePlan, type SynthOptions } from '../src/synth';

const fixture = (o: SynthOptions, groups: BenchGroup[], id = `${o.variant}-${o.seed}`): BenchFixture => {
  const p = generatePlan({ cmPerPx: 2.2, ...o });
  return { id, groups, image: p.image, truth: p.truth };
};
let tick = 0;
const clock =
  (stepMs = 1) =>
  () => {
    tick += stepMs;
    return tick;
  };

const CLEAN: BenchFixture[] = [1, 2, 3].map((seed) => fixture({ seed, variant: 'clean-filled' }, ['clean']));

describe('bench runner and gates with trivial detectors', () => {
  const runAll = (fx: BenchFixture[], d: Detector, runs = 1): FixtureResult[] =>
    fx.map((f) => runFixture(f, d, clock(), runs));

  it('the exact ground truth passes every hard gate', () => {
    const results = runAll(CLEAN, makeOracleDetector('oracle'));
    const checks = evaluateGates(results, { timeFactor: 1 });
    expect(hardFailures(checks)).toEqual([]);
    expect(checks.filter((c) => c.gate === 'clean-plan')).toHaveLength(3);
    expect(checks.some((c) => c.gate === 'clean-aggregate' && c.ok)).toBe(true);
    for (const r of results) expect([r.metrics.recall, r.metrics.falsePositive]).toEqual([expect.closeTo(1, 6), 0]);
  });

  it('a slightly perturbed ground truth still passes and shows small errors', () => {
    const results = runAll(CLEAN, makeOracleDetector('jittered'));
    expect(hardFailures(evaluateGates(results, { timeFactor: 1 }))).toEqual([]);
    expect(results.every((r) => r.metrics.falsePositive > 0)).toBe(true);
  });

  it('a detector that drops a third of the walls fails the per-plan and aggregate gates', () => {
    const failures = hardFailures(evaluateGates(runAll(CLEAN, makeOracleDetector('broken')), { timeFactor: 1 }));
    expect(failures.some((f) => f.gate === 'clean-aggregate')).toBe(true);
    expect(failures.filter((f) => f.gate === 'clean-plan').length).toBeGreaterThan(0);
  });

  it('a failed outcome fails the per-plan floor even when the metrics are fine', () => {
    const oracle = makeOracleDetector('oracle');
    const failed: Detector = (i, f) => ({ ...oracle(i, f), outcome: 'failed', failureReason: 'low-coverage' });
    const failures = hardFailures(evaluateGates(runAll(CLEAN.slice(0, 1), failed), { timeFactor: 1 }));
    expect(failures.map((f) => f.message).join()).toContain('outcome failed');
  });

  it('a throwing detector is recorded and fails the gates', () => {
    const boom: Detector = () => {
      throw new Error('boom');
    };
    const results = runAll(CLEAN.slice(0, 1), boom);
    expect(results[0]?.threw).toBe('boom');
    expect(results[0]?.metrics.recall).toBe(0);
    expect(hardFailures(evaluateGates(results, { timeFactor: 1 })).length).toBeGreaterThan(0);
  });

  it('hands the detector the ROI crop and adds the ROI origin back when scoring', () => {
    const fx = fixture({ seed: 1, variant: 'clean-filled' }, ['clean']);
    const roi = { x: 40, y: 30, width: fx.image.width - 100, height: fx.image.height - 70 };
    const cropped: BenchFixture = { ...fx, truth: { ...fx.truth, roiPx: roi } };
    let seen: { w: number; h: number } | null = null;
    const oracle = makeOracleDetector('oracle');
    const r = runFixture(
      cropped,
      (i, f) => {
        seen = { w: i.roiImage.width, h: i.roiImage.height };
        return oracle(i, f);
      },
      clock(),
    );
    expect(seen).toEqual({ w: roi.width, h: roi.height });
    expect(r.metrics.recall).toBeCloseTo(1, 6);
    expect(r.metrics.falsePositive).toBe(0);
  });

  it('timing: median of 3 runs against 5 s x factor', () => {
    const fx = fixture({ seed: 1, variant: 'clean-filled' }, ['timing']);
    const oracle = makeOracleDetector('oracle');
    const slow = runFixture(fx, oracle, clock(6000), 3);
    expect(slow.timesMs).toHaveLength(3);
    expect(slow.medianMs).toBe(6000);
    expect(hardFailures(evaluateGates([slow], { timeFactor: 1 })).map((c) => c.gate)).toEqual(['timing']);
    expect(hardFailures(evaluateGates([slow], { timeFactor: 2 }))).toEqual([]);
    const fast = runFixture(fx, oracle, clock(4000), 3);
    expect(hardFailures(evaluateGates([fast], { timeFactor: 1 }))).toEqual([]);
    // one slow outlier does not fail the median
    const times = [100, 9000, 100];
    let call = 0;
    let t = 0;
    const outlier = runFixture(
      fx,
      oracle,
      () => {
        call++;
        if (call % 2 === 1) return t;
        t += times[call / 2 - 1] as number;
        return t;
      },
      3,
    );
    expect(outlier.medianMs).toBe(100);
  });

  describe('noisy (behaviour only)', () => {
    const noisy = fixture(
      { seed: 5, variant: 'clean-filled', noisy: { rotateDeg: 1, gaussianSigma: 5, blurPx: 0.5 } },
      ['noisy'],
    );
    const run = (d: Detector, step = 1) => runFixture(noisy, d, clock(step));

    it('low recall is printed, not gated', () => {
      const empty: Detector = () => resultOf([], []);
      const r = run(empty);
      const checks = evaluateGates([r], { timeFactor: 1 });
      expect(hardFailures(checks)).toEqual([]);
      expect(checks[0]?.message).toContain('below the 60.0% target');
    });
    it('a failed run must suggest drawing manually', () => {
      const failedNoHint: Detector = () => ({
        ...resultOf([], []),
        outcome: 'failed',
        failureReason: 'no-segments',
        suggestions: ['raise-sensitivity'],
      });
      expect(hardFailures(evaluateGates([run(failedNoHint)], { timeFactor: 1 }))).toHaveLength(1);
      const failedEmpty: Detector = () => ({
        ...resultOf([], []),
        outcome: 'failed',
        failureReason: 'no-segments',
        suggestions: [],
      });
      expect(hardFailures(evaluateGates([run(failedEmpty)], { timeFactor: 1 }))).toHaveLength(1);
      const ok: Detector = () => ({
        ...resultOf([], []),
        outcome: 'failed',
        failureReason: 'no-segments',
        suggestions: ['draw-manually', 'pick-wall-colour'],
      });
      expect(hardFailures(evaluateGates([run(ok)], { timeFactor: 1 }))).toEqual([]);
    });
    it('a throw or more than 10 s x factor fails', () => {
      const boom: Detector = () => {
        throw new Error('x');
      };
      expect(hardFailures(evaluateGates([run(boom)], { timeFactor: 1 }))).toHaveLength(1);
      const oracle = makeOracleDetector('oracle');
      const slow = run(oracle, 11_000);
      expect(hardFailures(evaluateGates([slow], { timeFactor: 1 }))).toHaveLength(1);
      expect(hardFailures(evaluateGates([slow], { timeFactor: 2 }))).toEqual([]);
    });
  });

  describe('real plans (R-67)', () => {
    const real = (tags: BenchFixture['truth']['tags']): BenchFixture => {
      const f = fixture({ seed: 9, variant: 'clean-filled' }, ['real'], 'real:flat');
      return { ...f, truth: { ...f.truth, tags } };
    };
    const miss: Detector = () => resultOf([], []);

    it('no samples prints the SOFT line and gates nothing', () => {
      const lines = formatReport([], evaluateGates([], { timeFactor: 1 }));
      expect(lines).toContain('real-plan gate: SOFT (no samples)');
      expect(lines.join('\n')).toContain('all hard gates PASS');
    });

    it('a missed real plan is MISS and never fails the run while the gate is soft', () => {
      const results = [runFixture(real(['clean', 'filled']), miss, clock())];
      const checks = evaluateGates(results, { timeFactor: 1 });
      expect(checks[0]?.ok).toBe(false);
      expect(checks[0]?.mode).toBe('soft');
      expect(hardFailures(checks)).toEqual([]);
      expect(formatReport(results, checks).join('\n')).toContain('MISS');
    });

    it('flipping REAL_GATE to hard makes the same miss fail the run', () => {
      const results = [runFixture(real(['clean', 'filled']), miss, clock())];
      expect(hardFailures(evaluateGates(results, { timeFactor: 1, realGate: 'hard' }))).toHaveLength(1);
    });

    it('a real plan that meets its targets passes; non-clean plans only need not to fail', () => {
      const ok = runFixture(real(['clean', 'filled']), makeOracleDetector('oracle'), clock());
      expect(evaluateGates([ok], { timeFactor: 1 })[0]?.ok).toBe(true);
      const noisyMiss = runFixture(real(['noisy', 'filled']), miss, clock());
      expect(evaluateGates([noisyMiss], { timeFactor: 1 })[0]?.ok).toBe(true);
    });

    it('outlined / hatched-coarse real plans print the R-68 promotion note', () => {
      const results = [runFixture(real(['clean', 'outlined']), makeOracleDetector('oracle'), clock())];
      expect(formatReport(results, evaluateGates(results, { timeFactor: 1 })).join('\n')).toContain(
        'R-68 would be promoted to Must - tell the coordinator',
      );
    });
  });

  it('the report prints per-plan floors and the aggregate for the clean set', () => {
    const results = runAll(CLEAN, makeOracleDetector('jittered'));
    const text = formatReport(results, evaluateGates(results, { timeFactor: 1 })).join('\n');
    expect(text).toContain('clean-filled-1');
    expect(text).toContain('aggregate (3 plans)');
    expect(text).toContain('aggregate gate: PASS');
    expect(text).toContain('PASS');
  });
});
