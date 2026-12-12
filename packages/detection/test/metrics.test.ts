import { describe, expect, it } from 'vitest';
import {
  aggregateMetrics,
  computeMetrics,
  cornerRate,
  cornersOf,
  intervalIoU,
  type MeasuredOpening,
  type MeasuredWall,
  openingRecall,
  sampleSegment,
  type TruthOpening,
  type TruthWall,
} from '../src/bench';
import { junctionsOf } from '../src/bench/topology';

const tw = (ax: number, ay: number, bx: number, by: number, t = 20): TruthWall => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: t,
});
const mw = (id: string, ax: number, ay: number, bx: number, by: number, t = 20): MeasuredWall => ({
  tempId: id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: t,
});
const run = (
  truth: TruthWall[],
  det: MeasuredWall[],
  truthOpenings: TruthOpening[] = [],
  detOpenings: MeasuredOpening[] = [],
) => computeMetrics({ walls: truth, openings: truthOpenings }, { walls: det, openings: detOpenings });

// An L of two 300 cm walls meeting at (0, 0).
const L_TRUTH = [tw(0, 0, 300, 0), tw(0, 0, 0, 300)];

describe('sampleSegment', () => {
  it('samples every 2 cm with both ends and weights that add up to the length', () => {
    const s = sampleSegment({ a: { x: 0, y: 0 }, b: { x: 101, y: 0 } });
    expect(s[0]?.t).toBe(0);
    expect(s[s.length - 1]?.t).toBe(101);
    expect(s.reduce((a, x) => a + x.w, 0)).toBeCloseTo(101, 9);
    expect(s[10]?.w).toBeCloseTo(2, 9); // interior samples carry 2 cm
    expect(s[0]?.w).toBeCloseTo(1, 9); // an end sample carries its actual share
  });
  it('handles a zero-length segment', () => {
    expect(sampleSegment({ a: { x: 5, y: 5 }, b: { x: 5, y: 5 } })).toHaveLength(1);
  });
});

describe('recall, false positives, thickness', () => {
  it('a perfect detection scores 1 / 0 / 1', () => {
    const m = run(L_TRUTH, [mw('a', 0, 0, 300, 0), mw('b', 0, 0, 0, 300)]);
    expect(m.recall).toBeCloseTo(1, 9);
    expect(m.falsePositive).toBe(0);
    expect(m.thicknessOk).toBeCloseTo(1, 9);
  });

  it('a missing wall halves recall and does not create false positives', () => {
    const m = run(L_TRUTH, [mw('a', 0, 0, 300, 0)]);
    expect(m.recall).toBeCloseTo(0.5, 6);
    expect(m.falsePositive).toBe(0);
  });

  it('an extra wall counts its length as false positive', () => {
    const m = run(L_TRUTH, [mw('a', 0, 0, 300, 0), mw('b', 0, 0, 0, 300), mw('x', 100, 100, 100, 200)]);
    expect(m.recall).toBeCloseTo(1, 6);
    expect(m.falsePositive).toBeCloseTo(100 / 700, 6);
  });

  it('a 6 cm offset matches a 20 cm wall (tolerance 10) but not a 10 cm wall (tolerance 5)', () => {
    const thick = run([tw(0, 0, 300, 0, 20)], [mw('a', 0, 6, 300, 6)]);
    expect(thick.recall).toBeCloseTo(1, 6);
    expect(thick.falsePositive).toBe(0);
    const thin = run([tw(0, 0, 300, 0, 10)], [mw('a', 0, 6, 300, 6)]);
    expect(thin.recall).toBe(0);
    expect(thin.falsePositive).toBe(1);
  });

  it('an 11 degree skew does not match, 9 degrees does', () => {
    const at = (deg: number): MeasuredWall => {
      const r = (deg * Math.PI) / 180;
      return mw('a', 0, 0, 300 * Math.cos(r), 300 * Math.sin(r), 20);
    };
    // a 300 cm wall tilted by 9 deg drifts 47 cm: only its first stretch is within the distance rule
    expect(run([tw(0, 0, 300, 0)], [at(11)]).recall).toBe(0);
    expect(run([tw(0, 0, 300, 0)], [at(9)]).recall).toBeGreaterThan(0.1);
    expect(run([tw(0, 0, 300, 0)], [at(11)]).falsePositive).toBe(1);
  });

  it('thickness within max(3 cm, 30 %) is OK, beyond is not', () => {
    expect(run([tw(0, 0, 300, 0, 10)], [mw('a', 0, 0, 300, 0, 13)]).thicknessOk).toBeCloseTo(1, 6);
    expect(run([tw(0, 0, 300, 0, 10)], [mw('a', 0, 0, 300, 0, 14)]).thicknessOk).toBe(0);
    expect(run([tw(0, 0, 300, 0, 50)], [mw('a', 0, 0, 300, 0, 65)]).thicknessOk).toBeCloseTo(1, 6);
    expect(run([tw(0, 0, 300, 0, 50)], [mw('a', 0, 0, 300, 0, 66)]).thicknessOk).toBe(0);
  });

  it('detects nothing: recall 0, FP 0 (nothing detected), no throw', () => {
    const m = run(L_TRUTH, []);
    expect(m.recall).toBe(0);
    expect(m.falsePositive).toBe(0);
    expect(m.cornersJoined).toBe(0);
    expect(m.cornersTotal).toBe(1);
  });
});

describe('corners', () => {
  it('joined: both walls detected and connected by a node at the corner', () => {
    const m = run(L_TRUTH, [mw('a', 0, 0, 300, 0), mw('b', 0, 0, 0, 300)]);
    expect([m.cornersJoined, m.cornersTotal]).toEqual([1, 1]);
  });

  it('unjoined: the detected walls stop 3 cm short of each other', () => {
    const m = run(L_TRUTH, [mw('a', 3, 0, 300, 0), mw('b', 0, 3, 0, 300)]);
    expect([m.cornersJoined, m.cornersTotal]).toEqual([0, 1]);
    expect(m.recall).toBeGreaterThan(0.95);
  });

  it('a detected tee that touches the other wall counts as joined', () => {
    const m = run(
      L_TRUTH,
      [mw('a', 0, 0, 300, 0), mw('b', 0, 0, 0, 300)].map((w) => w),
    );
    expect(m.cornersJoined).toBe(1);
    const tee = run([tw(0, 0, 300, 0), tw(100, 0, 100, 200)], [mw('h', 0, 0, 300, 0), mw('s', 100, 0, 100, 200)]);
    expect([tee.cornersJoined, tee.cornersTotal]).toEqual([2, 2]);
  });

  it('one detected wall spanning both GT walls is not a joined corner', () => {
    const m = run(L_TRUTH, [mw('a', 0, 0, 300, 0)]);
    expect(m.cornersJoined).toBe(0);
  });

  it('counts corners per junction: L 1, tee 2, X node 4, collinear continuation 0', () => {
    const count = (walls: TruthWall[]): number => junctionsOf(walls).reduce((n, j) => n + cornersOf(j).length, 0);
    expect(count(L_TRUTH)).toBe(1);
    expect(count([tw(0, 0, 300, 0), tw(100, 0, 100, 200)])).toBe(2);
    expect(count([tw(0, 0, 100, 0), tw(0, 0, -100, 0), tw(0, 0, 0, 100), tw(0, 0, 0, -100)])).toBe(4);
    expect(count([tw(0, 0, 100, 0), tw(100, 0, 200, 0)])).toBe(0);
    // a 20 degree turn is below the 30 degree corner limit
    expect(count([tw(0, 0, 100, 0), tw(0, 0, 94, 34.2)])).toBe(0);
  });

  it('an X node is four corners, all joined when the detected walls share the node', () => {
    const truth = [tw(0, 0, 100, 0), tw(0, 0, -100, 0), tw(0, 0, 0, 100), tw(0, 0, 0, -100)];
    const det = truth.map((w, i) => mw(`w${i}`, w.a.x, w.a.y, w.b.x, w.b.y));
    const m = run(truth, det);
    expect([m.cornersJoined, m.cornersTotal]).toEqual([4, 4]);
    expect(cornerRate(m)).toBe(1);
  });

  it('a plan without corners has a corner rate of 1', () => {
    expect(cornerRate(run([tw(0, 0, 100, 0)], [mw('a', 0, 0, 100, 0)]))).toBe(1);
  });
});

describe('opening recall', () => {
  const truthWall = [tw(0, 0, 400, 0)];
  const opening: TruthOpening = { wall: 0, offsetCm: 150, widthCm: 90, type: 'door' };
  const hit = (so: Omit<MeasuredOpening, 'wallTempId'>, det = mw('d', 0, 0, 400, 0)): boolean => {
    const m = run(truthWall, [det], [opening], [{ wallTempId: 'd', ...so }]);
    return m.openingsHit === 1;
  };

  it('hits on identical intervals and on an IoU of exactly 0.5, misses below', () => {
    expect(hit({ offsetCm: 150, widthCm: 90 })).toBe(true);
    expect(hit({ offsetCm: 180, widthCm: 90 })).toBe(true); // overlap 60 / union 120
    expect(hit({ offsetCm: 200, widthCm: 90 })).toBe(false); // overlap 40 / union 140
  });

  it('uses the centre convention also when the detected wall runs the other way', () => {
    // detected wall from x = 400 to x = 0: its offset 250 is x = 150
    expect(hit({ offsetCm: 250, widthCm: 90 }, mw('d', 400, 0, 0, 0))).toBe(true);
    expect(hit({ offsetCm: 150, widthCm: 90 }, mw('d', 400, 0, 0, 0))).toBe(false);
  });

  it('a suggestion on another wall does not count, and recall is reported as a share', () => {
    const m = run(truthWall, [mw('d', 0, 0, 400, 0)], [opening], [{ wallTempId: 'zzz', offsetCm: 150, widthCm: 90 }]);
    expect(m.openingsHit).toBe(0);
    expect(openingRecall(m)).toBe(0);
    expect(openingRecall(run(truthWall, [], []))).toBeNull();
  });

  it('intervalIoU basics', () => {
    expect(intervalIoU(0, 10, 0, 10)).toBe(1);
    expect(intervalIoU(0, 10, 10, 20)).toBe(0);
    expect(intervalIoU(0, 10, 5, 15)).toBeCloseTo(1 / 3, 9);
  });
});

describe('aggregate', () => {
  it('weights rates by length and corners by count', () => {
    const big = run([tw(0, 0, 1000, 0)], [mw('a', 0, 0, 1000, 0)]); // recall 1, 1000 cm
    const small = run([tw(0, 0, 100, 0)], []); // recall 0, 100 cm
    const agg = aggregateMetrics([big, small]);
    expect(agg.recall).toBeCloseTo(1000 / 1100, 6);
    expect(agg.recall).not.toBeCloseTo(0.5, 2);
    expect(agg.gtLengthCm).toBeCloseTo(1100, 6);
  });
});
