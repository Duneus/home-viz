import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-10c';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.import.${name}`, WP);

/** "Import plan" and "Recalibrate" menu/toolbar entries. */
export const importActions = {
  importPlan: stub('importPlan'),
  recalibrate: stub('recalibrate'),
} as const satisfies Record<string, ActionRun>;
