import { generatePlan, type SynthOptions, type SynthPlan } from '../src/synth';
import { jpegRoundTrip } from './jpeg';

/** Builds a plan the way the bench does: generator, then the JPEG step for noisy ones. */
export function buildPlan(o: SynthOptions): SynthPlan {
  const plan = generatePlan(o);
  return o.noisy ? { ...plan, image: jpegRoundTrip(plan.image) } : plan;
}

export const fixtureName = (o: SynthOptions): string =>
  `${o.variant}-${o.seed}${o.noisy ? '-noisy' : ''}${o.longSidePx ? '-cap' : ''}`;
