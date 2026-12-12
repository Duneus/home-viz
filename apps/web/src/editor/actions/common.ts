import { globalStore } from '../../store/globalStore';
import type { AppStoreApi, ToolId } from '../../store/store';
import { actionAvailability, availabilityInput } from '../availability';
import { shortcutOverlayStore } from '../keyboard/overlayStore';
import { toolContextFor } from '../keyboard/toolContext';
import { TOOLS } from '../tools/registry';
import type { ActionContext, ActionId, ActionRun } from './types';

function switchTool(id: ToolId, action: ActionId): ActionRun {
  return ({ store }) => {
    const s = store.getState();
    if (actionAvailability(availabilityInput(s), action).enabled) s.setTool(id);
  };
}

/** Esc: cancel gesture, else tool.cancel(), else clear selection, else switch to Select (A§7.5). */
function escapeCascade({ store }: ActionContext): void {
  const s = store.getState();
  if (s.gesture) {
    s.cancelGesture();
    return;
  }
  if (TOOLS[s.tool].cancel?.(toolContextFor(store))) return;
  if (s.selection.kind !== 'none') {
    s.setSelection({ kind: 'none' });
    return;
  }
  if (s.tool !== 'select') s.setTool('select');
}

const setViewMode =
  (mode: '2d' | 'split' | '3d'): ActionRun =>
  ({ store }: { store: AppStoreApi }) =>
    store.getState().setViewMode(mode);

/** Undo/redo, fit, view modes, Esc cascade, grid snap, shortcut overlay and tool switching. */
export const commonActions = {
  undo: ({ store }) => store.getState().undo(),
  redo: ({ store }) => store.getState().redo(),
  /** `camera2D: null` means "fit": the plan view refits whenever it becomes null (A§4.1). */
  fitToView: ({ store }) => store.getState().setCamera2D(null),
  viewMode2d: setViewMode('2d'),
  viewModeSplit: setViewMode('split'),
  viewMode3d: setViewMode('3d'),
  escape: escapeCascade,
  toggleGridSnap: () => globalStore.getState().setSettings({ grid: !globalStore.getState().settings.grid }),
  toggleShortcutOverlay: () => shortcutOverlayStore.getState().toggle(),
  toolSelect: switchTool('select', 'toolSelect'),
  toolPan: switchTool('pan', 'toolPan'),
  toolCalibrate: switchTool('calibrate', 'toolCalibrate'),
  toolWall: switchTool('wall', 'toolWall'),
  toolDoor: switchTool('door', 'toolDoor'),
  toolWindow: switchTool('window', 'toolWindow'),
  toolMeasure: switchTool('measure', 'toolMeasure'),
} as const satisfies Record<string, ActionRun>;
