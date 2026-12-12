import { describe, expect, it } from 'vitest';
import { GROUND_TRUTH_TAGS, parseGroundTruth } from '../src/bench';
import type { SynthVariant } from '../src/synth';
import {
  GATED_SET,
  generatePlan,
  NOISY_SET,
  REPORT_SET,
  type SynthOptions,
  type SynthPlan,
  TIMING_SET,
} from '../src/synth';

const VARIANTS: SynthVariant[] = [
  'clean-filled',
  'clean-hatched-fine',
  'light-fill',
  'shaded-touching',
  'outlined',
  'hatched-coarse',
];

const luma = (p: SynthPlan, xPx: number, yPx: number): number => {
  const x = Math.min(p.image.width - 1, Math.max(0, Math.floor(xPx)));
  const y = Math.min(p.image.height - 1, Math.max(0, Math.floor(yPx)));
  const o = (y * p.image.width + x) * 4;
  const d = p.image.data;
  return 0.299 * (d[o] as number) + 0.587 * (d[o + 1] as number) + 0.114 * (d[o + 2] as number);
};
const scaleOf = (p: SynthPlan): number =>
  p.truth.calibration.lengthCm /
  Math.hypot(p.truth.calibration.p2.x - p.truth.calibration.p1.x, p.truth.calibration.p2.y - p.truth.calibration.p1.y);

/** Centre-line samples (cm) clear of openings and of the wall ends. */
function bandSamples(p: SynthPlan, wallIndex: number): Array<{ x: number; y: number }> {
  const w = p.truth.walls[wallIndex] as SynthPlan['truth']['walls'][number];
  const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const ux = (w.b.x - w.a.x) / len;
  const uy = (w.b.y - w.a.y) / len;
  const holes = p.truth.openings
    .filter((o) => o.wall === wallIndex)
    .map((o) => [o.offsetCm - o.widthCm / 2 - 10, o.offsetCm + o.widthCm / 2 + 10]);
  const out: Array<{ x: number; y: number }> = [];
  for (let t = w.thicknessCm; t < len - w.thicknessCm; t += 15) {
    if (holes.some(([lo, hi]) => t > (lo as number) && t < (hi as number))) continue;
    out.push({ x: w.a.x + ux * t, y: w.a.y + uy * t });
  }
  return out;
}

const SAMPLE_PLANS: SynthOptions[] = VARIANTS.flatMap((variant) => [1, 2, 3].map((seed) => ({ seed, variant })));
const plans = new Map<string, SynthPlan>();
const planOf = (o: SynthOptions): SynthPlan => {
  const key = JSON.stringify(o);
  let p = plans.get(key);
  if (!p) {
    p = generatePlan(o);
    plans.set(key, p);
  }
  return p;
};

describe('generatePlan', () => {
  it('is deterministic and varies with the seed and the variant', () => {
    const a = generatePlan({ seed: 7, variant: 'clean-filled' });
    const b = generatePlan({ seed: 7, variant: 'clean-filled' });
    expect(b.image.data).toEqual(a.image.data);
    expect(b.truth).toEqual(a.truth);
    expect(generatePlan({ seed: 8, variant: 'clean-filled' }).truth.walls).not.toEqual(a.truth.walls);
    expect(generatePlan({ seed: 7, variant: 'outlined' }).truth.walls).not.toEqual(a.truth.walls);
  });

  it.each(SAMPLE_PLANS)('ground truth is valid and consistent: $variant seed $seed', (o) => {
    const p = planOf(o);
    const s = scaleOf(p);
    expect(() => parseGroundTruth({ ...p.truth, raster: 'x.raster.png' })).not.toThrow();
    expect(p.truth.source).toBe('synthetic');
    expect(p.truth.roiPx).toEqual({ x: 0, y: 0, width: p.image.width, height: p.image.height });
    expect(s).toBeGreaterThanOrEqual(0.8 - 1e-9);
    expect(s).toBeLessThanOrEqual(2.5 + 1e-9);
    expect(p.truth.walls.length).toBeGreaterThanOrEqual(4);
    for (const w of p.truth.walls) {
      const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      expect(len).toBeGreaterThan(50);
      expect(w.thicknessCm).toBeGreaterThanOrEqual(8);
      expect(w.thicknessCm).toBeLessThanOrEqual(30);
      for (const pt of [w.a, w.b]) {
        expect(pt.x).toBeGreaterThan(0);
        expect(pt.y).toBeGreaterThan(0);
        expect(pt.x).toBeLessThan(p.image.width * s);
        expect(pt.y).toBeLessThan(p.image.height * s);
      }
    }
    for (const op of p.truth.openings) {
      const w = p.truth.walls[op.wall] as SynthPlan['truth']['walls'][number];
      const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      expect(op.widthCm).toBeGreaterThanOrEqual(60);
      expect(op.widthCm).toBeLessThanOrEqual(250);
      expect(op.offsetCm - op.widthCm / 2).toBeGreaterThan(0);
      expect(op.offsetCm + op.widthCm / 2).toBeLessThan(len);
    }
    expect(p.truth.openings.length).toBeGreaterThan(0);
  });

  it('tags describe the variant', () => {
    expect(planOf({ seed: 1, variant: 'clean-filled' }).truth.tags).toEqual(['clean', 'filled']);
    expect(planOf({ seed: 1, variant: 'clean-hatched-fine' }).truth.tags).toEqual(['clean', 'hatched-fine']);
    expect(planOf({ seed: 1, variant: 'shaded-touching' }).truth.tags).toContain('shaded-touching');
    expect(planOf({ seed: 1, variant: 'outlined' }).truth.tags).toContain('outlined');
    expect(planOf({ seed: 1, variant: 'hatched-coarse' }).truth.tags).toContain('hatched-coarse');
    expect(planOf({ seed: 1, variant: 'light-fill' }).truth.tags).toContain('light-fill');
    for (const t of SAMPLE_PLANS.flatMap((o) => planOf(o).truth.tags)) expect(GROUND_TRUTH_TAGS).toContain(t);
  });

  it('draws the wall bands where the ground truth says (filled and light fill)', () => {
    for (const o of [
      { seed: 1, variant: 'clean-filled' as const },
      { seed: 2, variant: 'shaded-touching' as const },
      { seed: 3, variant: 'light-fill' as const },
    ]) {
      const p = planOf(o);
      const s = scaleOf(p);
      let dark = 0;
      let total = 0;
      p.truth.walls.forEach((_, i) => {
        for (const pt of bandSamples(p, i)) {
          total++;
          if (luma(p, pt.x / s, pt.y / s) < 200) dark++;
        }
      });
      expect(total).toBeGreaterThan(20);
      expect(dark / total).toBeGreaterThan(0.97);
    }
  });

  it('leaves white margins and cuts the wall band open at doors and passages', () => {
    const p = planOf({ seed: 1, variant: 'clean-filled' });
    const s = scaleOf(p);
    expect(luma(p, 5, 5)).toBe(255);
    expect(luma(p, p.image.width - 5, 5)).toBe(255);
    let checked = 0;
    for (const o of p.truth.openings) {
      if (o.type === 'window') continue;
      const w = p.truth.walls[o.wall] as SynthPlan['truth']['walls'][number];
      const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const x = w.a.x + ((w.b.x - w.a.x) * o.offsetCm) / len;
      const y = w.a.y + ((w.b.y - w.a.y) * o.offsetCm) / len;
      // the centre-line at the opening centre is free of wall (a door leaf starts at the jamb, not the centre)
      expect(luma(p, x / s, y / s)).toBeGreaterThan(200);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('draws fine hatching with strokes at most 3 cm apart', () => {
    for (const seed of [1, 2, 3]) {
      const p = planOf({ seed, variant: 'clean-hatched-fine' });
      const s = scaleOf(p);
      expect(s).toBeLessThanOrEqual(1.5 + 1e-9);
      const idx = p.truth.walls.findIndex((w) => w.a.y === w.b.y && Math.abs(w.b.x - w.a.x) > 250);
      const w = p.truth.walls[idx] as SynthPlan['truth']['walls'][number];
      const row = Math.floor(w.a.y / s);
      const holes = p.truth.openings
        .filter((o) => o.wall === idx)
        .map((o) => [o.offsetCm - o.widthCm / 2 - 20, o.offsetCm + o.widthCm / 2 + 20]);
      const x0 = Math.min(w.a.x, w.b.x);
      const x1 = Math.max(w.a.x, w.b.x);
      let run = 0;
      let maxRun = 0;
      for (let x = x0 + 40; x < x1 - 40; x += s) {
        const t = Math.abs(x - w.a.x);
        const inHole = holes.some(([lo, hi]) => t > (lo as number) && t < (hi as number));
        if (inHole) {
          run = 0;
          continue;
        }
        if (luma(p, x / s, row) > 128) {
          run++;
          maxRun = Math.max(maxRun, run);
        } else run = 0;
      }
      // along a row diagonal strokes are pitch px apart, i.e. pitch / sqrt(2) px apart perpendicularly
      expect(maxRun * s).toBeLessThanOrEqual(3 * Math.SQRT2 + 1e-9);
    }
  });

  it('outlined walls are hollow in the middle of the band', () => {
    const p = planOf({ seed: 2, variant: 'outlined' });
    const s = scaleOf(p);
    const thick = p.truth.walls.findIndex((w) => w.thicknessCm >= 20);
    const light = bandSamples(p, thick).filter((pt) => luma(p, pt.x / s, pt.y / s) > 200).length;
    expect(light / bandSamples(p, thick).length).toBeGreaterThan(0.9);
  });

  it('shaded-touching plans have a shaded tone next to the walls', () => {
    const p = planOf({ seed: 1, variant: 'shaded-touching' });
    let mid = 0;
    for (let i = 0; i < p.image.data.length; i += 4) {
      const l =
        0.299 * (p.image.data[i] as number) +
        0.587 * (p.image.data[i + 1] as number) +
        0.114 * (p.image.data[i + 2] as number);
      if (l > 150 && l < 235) mid++;
    }
    expect(mid / (p.image.width * p.image.height)).toBeGreaterThan(0.01);
  });

  it('includes diagonal walls in some plans', () => {
    const diagonal = SAMPLE_PLANS.filter((o) =>
      planOf(o).truth.walls.some((w) => Math.abs(w.a.x - w.b.x) > 1 && Math.abs(w.a.y - w.b.y) > 1),
    );
    expect(diagonal.length).toBeGreaterThan(0);
  });

  it('noisy plans rotate the ground truth with the image', () => {
    const o: SynthOptions = {
      seed: 4,
      variant: 'clean-filled',
      noisy: { rotateDeg: 2.5, gaussianSigma: 8, blurPx: 0.8 },
    };
    const p = planOf(o);
    const s = scaleOf(p);
    expect(p.truth.tags).toContain('noisy');
    expect(p.truth.tags).not.toContain('clean');
    const slanted = p.truth.walls.filter((w) => w.a.x !== w.b.x && w.a.y !== w.b.y);
    expect(slanted.length).toBeGreaterThan(0);
    let dark = 0;
    let total = 0;
    p.truth.walls.forEach((_, i) => {
      for (const pt of bandSamples(p, i)) {
        total++;
        if (luma(p, pt.x / s, pt.y / s) < 150) dark++;
      }
    });
    expect(dark / total).toBeGreaterThan(0.93);
    const clean = planOf({ seed: 4, variant: 'clean-filled' });
    expect(p.image.data).not.toEqual(clean.image.data);
  });

  it('a forced long side gives a working image at the 4000 px cap', () => {
    const p = generatePlan(TIMING_SET[0] as SynthOptions);
    expect(Math.max(p.image.width, p.image.height)).toBe(4000);
    expect(p.truth.walls.length).toBeGreaterThan(40); // a multi-unit floor
  }, 60_000);
});

describe('fixture sets', () => {
  const key = (o: SynthOptions): string => JSON.stringify(o);

  it('GATED_SET: >= 20 clean filled + fine-hatched, >= 5 shaded-touching, includes TIMING_SET', () => {
    const base = GATED_SET.filter((o) => o.variant === 'clean-filled' || o.variant === 'clean-hatched-fine');
    expect(base.length).toBeGreaterThanOrEqual(20);
    expect(GATED_SET.filter((o) => o.variant === 'shaded-touching').length).toBeGreaterThanOrEqual(5);
    for (const t of TIMING_SET) expect(GATED_SET.map(key)).toContain(key(t));
    expect(GATED_SET.every((o) => !o.noisy)).toBe(true);
    expect(GATED_SET.every((o) => ['clean-filled', 'clean-hatched-fine', 'shaded-touching'].includes(o.variant))).toBe(
      true,
    );
    expect(new Set(GATED_SET.map(key)).size).toBe(GATED_SET.length);
  });

  it('TIMING_SET: >= 2 plans at the 4000 px cap, one filled and one fine-hatched', () => {
    expect(TIMING_SET.length).toBeGreaterThanOrEqual(2);
    expect(TIMING_SET.every((o) => o.longSidePx === 4000)).toBe(true);
    expect(TIMING_SET.map((o) => o.variant)).toEqual(expect.arrayContaining(['clean-filled', 'clean-hatched-fine']));
  });

  it('NOISY_SET: >= 10 plans within the R-19 noise ranges, at least one at the cap', () => {
    expect(NOISY_SET.length).toBeGreaterThanOrEqual(10);
    expect(NOISY_SET.some((o) => o.longSidePx === 4000)).toBe(true);
    for (const o of NOISY_SET) {
      expect(o.noisy).toBeDefined();
      expect(Math.abs(o.noisy?.rotateDeg ?? 99)).toBeLessThanOrEqual(3);
    }
  });

  it('REPORT_SET: >= 5 outlined and >= 5 coarse-hatched, plus light-fill', () => {
    expect(REPORT_SET.filter((o) => o.variant === 'outlined').length).toBeGreaterThanOrEqual(5);
    expect(REPORT_SET.filter((o) => o.variant === 'hatched-coarse').length).toBeGreaterThanOrEqual(5);
    expect(REPORT_SET.some((o) => o.variant === 'light-fill')).toBe(true);
  });

  it('fine-hatched plans always get a scale that resolves the hatching', () => {
    for (const o of [...GATED_SET, ...NOISY_SET].filter((x) => x.variant === 'clean-hatched-fine')) {
      expect(o.cmPerPx ?? 1).toBeLessThanOrEqual(1.5);
    }
  });
});
