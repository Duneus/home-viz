import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

/** P: enter/leave walk mode (R-57). */
export const walkActions = {
  toggleWalk: () => notImplemented('actions.walk.toggleWalk', 'WP-50'),
} as const satisfies Record<string, ActionRun>;
