import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-30';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.items.${name}`, WP);

/** Actions for `selection.kind === 'items'` (placements). The registry dispatches here. */
export const itemActions = {
  deleteSelection: stub('deleteSelection'),
  /** Mod+D: duplicate with a 20 cm offset. */
  duplicate: stub('duplicate'),
  /** R: rotate +90 degrees (group: about the bounding-box centre). */
  rotateCw: stub('rotateCw'),
  /** Shift+R */
  rotateCcw: stub('rotateCcw'),
  /** Arrows (1 cm) and Shift+Arrows (10 cm); merged into one history step per 1 s window (R-05d). */
  nudge: stub('nudge'),
  /** L */
  toggleLock: stub('toggleLock'),
} as const satisfies Record<string, ActionRun>;
