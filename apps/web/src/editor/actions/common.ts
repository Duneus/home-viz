import { notImplemented } from '@hvm/domain';
import type { ActionRun } from './types';

const WP = 'WP-10a';
const stub =
  (name: string): ActionRun =>
  () =>
    notImplemented(`actions.${name}`, WP);

/** Undo/redo, fit, view modes, Esc cascade, grid snap, shortcut overlay and tool switching. */
export const commonActions = {
  undo: stub('undo'),
  redo: stub('redo'),
  fitToView: stub('fitToView'),
  viewMode2d: stub('viewMode2d'),
  viewModeSplit: stub('viewModeSplit'),
  viewMode3d: stub('viewMode3d'),
  /** Esc: cancel gesture, else tool.cancel(), else clear selection, else switch to Select. */
  escape: stub('escape'),
  toggleGridSnap: stub('toggleGridSnap'),
  toggleShortcutOverlay: stub('toggleShortcutOverlay'),
  toolSelect: stub('toolSelect'),
  toolPan: stub('toolPan'),
  toolCalibrate: stub('toolCalibrate'),
  toolWall: stub('toolWall'),
  toolDoor: stub('toolDoor'),
  toolWindow: stub('toolWindow'),
  toolMeasure: stub('toolMeasure'),
} as const satisfies Record<string, ActionRun>;
