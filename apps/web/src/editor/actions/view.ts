import { applyCameraPreset } from '../../view3d/applyPreset';
import type { ActionRun } from './types';

/** 3D camera presets (R-55) and cutaway walls (R-58, a project setting, so it is one undo step). */
export const viewActions = {
  cameraTop: ({ store }) => applyCameraPreset(store, 'top'),
  cameraIso: ({ store }) => applyCameraPreset(store, 'iso'),
  cameraFit: ({ store }) => applyCameraPreset(store, 'fit'),
  toggleCutaway: ({ store }) =>
    store.getState().execute('Toggle cutaway walls', (d) => {
      d.settings.cutaway = !d.settings.cutaway;
    }),
} as const satisfies Record<string, ActionRun>;
