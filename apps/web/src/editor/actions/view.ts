import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-11';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.view.${name}`, WP);

/** 3D camera presets and cutaway walls (R-58). */
export const viewActions = {
  cameraTop: stub('cameraTop'),
  cameraIso: stub('cameraIso'),
  cameraFit: stub('cameraFit'),
  toggleCutaway: stub('toggleCutaway'),
} as const satisfies Record<string, ActionRun>;
