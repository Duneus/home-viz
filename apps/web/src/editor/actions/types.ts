import type { AppStoreApi } from '../../store/store';

export const ACTION_IDS = [
  // common.ts (WP-10a)
  'undo',
  'redo',
  'fitToView',
  'viewMode2d',
  'viewModeSplit',
  'viewMode3d',
  'escape',
  'toggleGridSnap',
  'toggleShortcutOverlay',
  'toolSelect',
  'toolPan',
  'toolCalibrate',
  'toolWall',
  'toolDoor',
  'toolWindow',
  'toolMeasure',
  // cross-kind: dispatch on selection.kind to structure.ts (WP-20) or items.ts (WP-30)
  'deleteSelection',
  'duplicate',
  'rotateCw',
  'rotateCcw',
  'nudge',
  'toggleLock',
  'flipSwing',
  'flipHinge',
  // layouts.ts (WP-42)
  'newLayout',
  'duplicateLayout',
  'renameLayout',
  'deleteLayout',
  'toggleCompare',
  // view.ts (WP-11)
  'cameraTop',
  'cameraIso',
  'cameraFit',
  'toggleCutaway',
  // walk.ts (WP-50)
  'toggleWalk',
  // detection.ts (WP-21)
  'detectWalls',
  // import.ts (WP-10c)
  'importPlan',
  'recalibrate',
] as const;

export type ActionId = (typeof ACTION_IDS)[number];

export interface ActionContext {
  store: AppStoreApi;
}

/** Arrow-key nudge: direction signs (screen: +x right, +y down) and the step. */
export interface NudgeArgs {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  stepCm: 1 | 10;
}

export type ActionRun = (ctx: ActionContext, args?: NudgeArgs) => void;

export interface Action {
  id: ActionId;
  label: string;
  run: ActionRun;
}
