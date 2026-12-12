import { commonActions } from './common';
import { detectionActions } from './detection';
import { importActions } from './import';
import { itemActions } from './items';
import { layoutActions } from './layouts';
import { structureActions } from './structure';
import { ACTION_IDS, type Action, type ActionContext, type ActionId, type ActionRun, type NudgeArgs } from './types';
import { viewActions } from './view';
import { walkActions } from './walk';

/** Runs `structure` or `items` depending on `selection.kind`; does nothing for the other kinds. */
function bySelection(structure: ActionRun | null, items: ActionRun | null): ActionRun {
  return (ctx: ActionContext, args?: NudgeArgs) => {
    const selection = ctx.store.getState().selection;
    if (selection.kind === 'structure') structure?.(ctx, args);
    else if (selection.kind === 'items') items?.(ctx, args);
  };
}

const RUNNERS: Record<ActionId, ActionRun> = {
  ...commonActions,
  deleteSelection: bySelection(structureActions.deleteSelection, itemActions.deleteSelection),
  duplicate: bySelection(null, itemActions.duplicate),
  rotateCw: bySelection(null, itemActions.rotateCw),
  rotateCcw: bySelection(null, itemActions.rotateCcw),
  nudge: bySelection(structureActions.nudge, itemActions.nudge),
  toggleLock: bySelection(null, itemActions.toggleLock),
  flipSwing: bySelection(structureActions.flipSwing, null),
  flipHinge: bySelection(structureActions.flipHinge, null),
  ...layoutActions,
  ...viewActions,
  ...walkActions,
  ...detectionActions,
  ...importActions,
};

const LABELS: Record<ActionId, string> = {
  undo: 'Undo',
  redo: 'Redo',
  fitToView: 'Fit to view',
  viewMode2d: '2D view',
  viewModeSplit: 'Split view',
  viewMode3d: '3D view',
  escape: 'Cancel / deselect',
  toggleGridSnap: 'Toggle grid snap',
  toggleShortcutOverlay: 'Keyboard shortcuts',
  toolSelect: 'Select',
  toolPan: 'Pan',
  toolCalibrate: 'Calibrate',
  toolWall: 'Draw wall',
  toolDoor: 'Door',
  toolWindow: 'Window',
  toolMeasure: 'Measure',
  deleteSelection: 'Delete',
  duplicate: 'Duplicate',
  rotateCw: 'Rotate +90°',
  rotateCcw: 'Rotate -90°',
  nudge: 'Nudge',
  toggleLock: 'Lock / unlock item',
  flipSwing: 'Flip door swing',
  flipHinge: 'Flip door hinge',
  newLayout: 'New layout',
  duplicateLayout: 'Duplicate layout',
  renameLayout: 'Rename layout',
  deleteLayout: 'Delete layout',
  toggleCompare: 'Compare layouts',
  cameraTop: 'Top view',
  cameraIso: 'Isometric view',
  cameraFit: 'Fit 3D view',
  toggleCutaway: 'Cutaway walls',
  toggleWalk: 'Walk mode',
  detectWalls: 'Detect walls',
  importPlan: 'Import plan',
  recalibrate: 'Recalibrate',
};

function buildRegistry(): Record<ActionId, Action> {
  const registry = {} as Record<ActionId, Action>;
  for (const id of ACTION_IDS) registry[id] = { id, label: LABELS[id], run: RUNNERS[id] };
  return registry;
}

/** Every action, created complete by WP-00. Owners fill the implementation files imported above. */
export const ACTIONS: Readonly<Record<ActionId, Action>> = buildRegistry();
