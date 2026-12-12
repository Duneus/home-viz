import { type Id, notImplemented, type ProjectDoc } from '@hvm/domain';
import type { Patch } from 'immer';

const WP = 'WP-10a';

export interface HistoryStep {
  label: string; // 'Move wall', 'Accept detection', ...
  patches: Patch[];
  inversePatches: Patch[];
  /**
   * From patch paths: ['placements', id] -> that placement's layoutId (before or after);
   * ['layouts', id] -> id.
   */
  affectedLayoutIds: Id[];
  mergeKey: string | null;
  at: number; // ms timestamp
}
export interface History {
  past: HistoryStep[];
  future: HistoryStep[];
}

export const HISTORY_LIMIT = 200; // >= 100 required
export const MERGE_WINDOW_MS = 1000;

type StepResult = { doc: ProjectDoc; history: History; step: HistoryStep } | null;

/** Clears future; merges if same mergeKey within the window (never after an undo/redo, never with a non-empty future). */
export const pushStep: (h: History, step: HistoryStep) => History = () => notImplemented('pushStep', WP);
export const undoStep: (h: History, doc: ProjectDoc) => StepResult = () => notImplemented('undoStep', WP);
export const redoStep: (h: History, doc: ProjectDoc) => StepResult = () => notImplemented('redoStep', WP);
/** R-05b: the layout to activate after undo/redo of `step`, or null to leave the active layout alone. */
export const layoutToActivate: (step: HistoryStep, activeLayoutId: Id | null, doc: ProjectDoc) => Id | null = () =>
  notImplemented('layoutToActivate', WP);
