import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

/** The "Detect walls" button: opens the detection dialog. */
export const detectionActions = {
  detectWalls: () => notImplemented('actions.detection.detectWalls', 'WP-21'),
} as const satisfies Record<string, ActionRun>;
