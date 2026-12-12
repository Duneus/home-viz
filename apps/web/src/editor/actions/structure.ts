import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-20';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.structure.${name}`, WP);

/** Actions for `selection.kind === 'structure'` (walls, openings). The registry dispatches here. */
export const structureActions = {
  deleteSelection: stub('deleteSelection'),
  nudge: stub('nudge'),
  /** X: flip door swing. */
  flipSwing: stub('flipSwing'),
  /** Shift+X: flip door hinge. */
  flipHinge: stub('flipHinge'),
} as const satisfies Record<string, ActionRun>;
