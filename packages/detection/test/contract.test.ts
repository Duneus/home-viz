import { describe, expect, it } from 'vitest';
import { REAL_GATE } from '../src/bench';
import { GATED_SET, generatePlan } from '../src/synth';

describe('detection contract stubs', () => {
  it('synth and bench subpaths load', () => {
    expect(GATED_SET).toEqual([]);
    expect(REAL_GATE).toBe('soft');
    expect(() => generatePlan({ seed: 1, variant: 'clean-filled' })).toThrowError('(WP-04a)');
  });
});
