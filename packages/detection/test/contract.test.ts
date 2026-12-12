import { describe, expect, it } from 'vitest';
import { REAL_GATE } from '../src/bench';
import { GATED_SET, generatePlan } from '../src/synth';

describe('detection contract', () => {
  it('synth and bench subpaths load and the real-plan gate is soft', () => {
    expect(GATED_SET.length).toBeGreaterThanOrEqual(20);
    expect(REAL_GATE).toBe('soft');
    const p = generatePlan({ seed: 1, variant: 'clean-filled' });
    expect(p.truth.walls.length).toBeGreaterThan(0);
  });
});
