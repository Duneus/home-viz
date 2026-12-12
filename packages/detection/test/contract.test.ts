import { describe, expect, it } from 'vitest';
import { runDetection } from '../src';
import { REAL_GATE } from '../src/bench';
import { GATED_SET, generatePlan } from '../src/synth';

describe('detection contract stubs', () => {
  it('runDetection names its owner until WP-04b lands', () => {
    expect(() =>
      runDetection({
        roiImage: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
        cmPerPx: 1,
        params: {
          roiPx: { x: 0, y: 0, width: 1, height: 1 },
          colorSamples: [],
          sensitivity: 0,
          minThicknessCm: 5,
          maxThicknessCm: 50,
          style: 'auto',
        },
      }),
    ).toThrowError('not implemented: runDetection (WP-04b)');
  });

  it('synth and bench subpaths load', () => {
    expect(GATED_SET).toEqual([]);
    expect(REAL_GATE).toBe('soft');
    expect(() => generatePlan({ seed: 1, variant: 'clean-filled' })).toThrowError('(WP-04a)');
  });
});
