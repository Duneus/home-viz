import type { ActionId, NudgeArgs } from '../actions/types';

/**
 * Key notation: optional `Mod+`, `Shift+`, `Alt+` prefixes followed by a `KeyboardEvent.key` value. `Mod` is Meta
 * on macOS and Ctrl elsewhere; single letters compare case-insensitively. Shift is written only where it
 * distinguishes the binding (Shift+R, Shift+X, Shift+Arrow); `?` already implies Shift on most layouts.
 */
export interface Shortcut {
  keys: string;
  action: ActionId;
  args?: NudgeArgs;
  label: string;
  group: 'Tools' | 'Edit' | 'View' | 'Items' | 'Walls';
}

/** Created complete by WP-00 from plan §5.3; WP-10a's keymap and overlay read it. */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: 'V', action: 'toolSelect', label: 'Select', group: 'Tools' },
  { keys: 'H', action: 'toolPan', label: 'Pan (or hold Space)', group: 'Tools' },
  { keys: 'C', action: 'toolCalibrate', label: 'Calibrate', group: 'Tools' },
  { keys: 'W', action: 'toolWall', label: 'Draw wall', group: 'Tools' },
  { keys: 'D', action: 'toolDoor', label: 'Door', group: 'Tools' },
  { keys: 'N', action: 'toolWindow', label: 'Window', group: 'Tools' },
  { keys: 'M', action: 'toolMeasure', label: 'Measure', group: 'Tools' },
  { keys: 'X', action: 'flipSwing', label: 'Flip door swing', group: 'Walls' },
  { keys: 'Shift+X', action: 'flipHinge', label: 'Flip door hinge', group: 'Walls' },
  { keys: '1', action: 'viewMode2d', label: '2D view', group: 'View' },
  { keys: '2', action: 'viewModeSplit', label: 'Split view', group: 'View' },
  { keys: '3', action: 'viewMode3d', label: '3D view', group: 'View' },
  { keys: 'P', action: 'toggleWalk', label: 'Walk mode (3D)', group: 'View' },
  { keys: 'Escape', action: 'escape', label: 'Cancel gesture, deselect, then Select tool', group: 'Edit' },
  { keys: 'Mod+Z', action: 'undo', label: 'Undo', group: 'Edit' },
  { keys: 'Mod+Shift+Z', action: 'redo', label: 'Redo', group: 'Edit' },
  { keys: 'Delete', action: 'deleteSelection', label: 'Delete selection', group: 'Edit' },
  { keys: 'Backspace', action: 'deleteSelection', label: 'Delete selection', group: 'Edit' },
  { keys: 'Mod+D', action: 'duplicate', label: 'Duplicate', group: 'Items' },
  { keys: 'R', action: 'rotateCw', label: 'Rotate +90°', group: 'Items' },
  { keys: 'Shift+R', action: 'rotateCcw', label: 'Rotate -90°', group: 'Items' },
  { keys: 'ArrowLeft', action: 'nudge', args: { dx: -1, dy: 0, stepCm: 1 }, label: 'Nudge 1 cm', group: 'Items' },
  { keys: 'ArrowRight', action: 'nudge', args: { dx: 1, dy: 0, stepCm: 1 }, label: 'Nudge 1 cm', group: 'Items' },
  { keys: 'ArrowUp', action: 'nudge', args: { dx: 0, dy: -1, stepCm: 1 }, label: 'Nudge 1 cm', group: 'Items' },
  { keys: 'ArrowDown', action: 'nudge', args: { dx: 0, dy: 1, stepCm: 1 }, label: 'Nudge 1 cm', group: 'Items' },
  {
    keys: 'Shift+ArrowLeft',
    action: 'nudge',
    args: { dx: -1, dy: 0, stepCm: 10 },
    label: 'Nudge 10 cm',
    group: 'Items',
  },
  {
    keys: 'Shift+ArrowRight',
    action: 'nudge',
    args: { dx: 1, dy: 0, stepCm: 10 },
    label: 'Nudge 10 cm',
    group: 'Items',
  },
  { keys: 'Shift+ArrowUp', action: 'nudge', args: { dx: 0, dy: -1, stepCm: 10 }, label: 'Nudge 10 cm', group: 'Items' },
  {
    keys: 'Shift+ArrowDown',
    action: 'nudge',
    args: { dx: 0, dy: 1, stepCm: 10 },
    label: 'Nudge 10 cm',
    group: 'Items',
  },
  { keys: 'G', action: 'toggleGridSnap', label: 'Toggle grid snap', group: 'View' },
  { keys: 'F', action: 'fitToView', label: 'Fit to view', group: 'View' },
  { keys: 'L', action: 'toggleLock', label: 'Lock / unlock item', group: 'Items' },
  { keys: '?', action: 'toggleShortcutOverlay', label: 'Show this overlay', group: 'View' },
];

/** Modifier behaviours (held keys, not actions); listed in the overlay (plan §5.3). */
export const MODIFIER_HINTS: readonly { keys: string; label: string }[] = [
  { keys: 'Space (hold)', label: 'Pan' },
  { keys: 'Alt (hold)', label: 'Disable snapping' },
  { keys: 'Shift (while rotating)', label: 'Free rotation' },
];
