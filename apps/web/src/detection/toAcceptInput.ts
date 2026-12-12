import type { DetectionResult } from '@hvm/detection';
import { type AcceptInput, type Id, notImplemented } from '@hvm/domain';

/**
 * Maps the (re-filtered) proposal to the domain op input: allocates wall/opening ids, remaps opening wallIds and
 * computes the LENGTH-WEIGHTED MEDIAN thickness (not stats.typicalThicknessCm, which is a mode).
 */
export const toAcceptInput: (
  proposal: Omit<DetectionResult, 'mask'>,
  ids: { runId: Id | null; newId: () => Id },
) => AcceptInput = () => notImplemented('toAcceptInput', 'WP-21');
