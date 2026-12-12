import { openPlanPicker } from '../../import/planImport';
import type { ActionRun } from './types';

/** "Import plan" and "Recalibrate" menu/toolbar entries. */
export const importActions = {
  /** Opens the file picker of the mounted import flow (the same flow handles drops and Home's hand-over). */
  importPlan: () => {
    if (!openPlanPicker()) throw new Error('The import flow is not mounted');
  },
  /** Back to Plan setup and the Calibrate tool; drawing a new reference line leads to the confirm dialog (R-13). */
  recalibrate: ({ store }) => {
    const s = store.getState();
    if (s.view.step !== 'setup') s.setStep('setup');
    store.getState().setTool('calibrate');
  },
} as const satisfies Record<string, ActionRun>;
