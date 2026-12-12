import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-42';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.layouts.${name}`, WP);

export const layoutActions = {
  newLayout: stub('newLayout'),
  duplicateLayout: stub('duplicateLayout'),
  renameLayout: stub('renameLayout'),
  deleteLayout: stub('deleteLayout'),
  toggleCompare: stub('toggleCompare'),
} as const satisfies Record<string, ActionRun>;
