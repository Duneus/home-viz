import type { Id, ProjectDoc } from '@hvm/domain';
import { applyPatches, enablePatches, type Patch } from 'immer';

enablePatches();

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

export const EMPTY_HISTORY: History = { past: [], future: [] };

type StepResult = { doc: ProjectDoc; history: History; step: HistoryStep } | null;

/**
 * Clears future; merges into the newest step if both carry the same mergeKey and are at most MERGE_WINDOW_MS
 * apart (the window rolls from the last merged step). Never merges while `future` is non-empty, and never into a
 * step that went through undo/redo (those lose their mergeKey, see `undoStep`).
 */
export function pushStep(h: History, step: HistoryStep): History {
  const last = h.past[h.past.length - 1];
  if (
    last &&
    h.future.length === 0 &&
    step.mergeKey !== null &&
    last.mergeKey === step.mergeKey &&
    step.at - last.at <= MERGE_WINDOW_MS
  ) {
    const merged: HistoryStep = {
      label: last.label,
      patches: [...last.patches, ...step.patches],
      inversePatches: [...step.inversePatches, ...last.inversePatches],
      affectedLayoutIds: [...new Set([...last.affectedLayoutIds, ...step.affectedLayoutIds])],
      mergeKey: last.mergeKey,
      at: step.at,
    };
    return { past: [...h.past.slice(0, -1), merged], future: [] };
  }
  const past = [...h.past, step];
  return { past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past, future: [] };
}

export function undoStep(h: History, doc: ProjectDoc): StepResult {
  const step = h.past[h.past.length - 1];
  if (!step) return null;
  const moved: HistoryStep = { ...step, mergeKey: null };
  return {
    doc: applyPatches(doc, step.inversePatches),
    history: { past: h.past.slice(0, -1), future: [...h.future, moved] },
    step,
  };
}

export function redoStep(h: History, doc: ProjectDoc): StepResult {
  const step = h.future[h.future.length - 1];
  if (!step) return null;
  const moved: HistoryStep = { ...step, mergeKey: null };
  return {
    doc: applyPatches(doc, step.patches),
    history: { past: [...h.past, moved], future: h.future.slice(0, -1) },
    step,
  };
}

/** Layouts a step touches, from its patch paths (placements map to their layout before and after the step). */
export function affectedLayouts(patches: readonly Patch[], before: ProjectDoc, after: ProjectDoc): Id[] {
  const ids = new Set<Id>();
  const addAllPlacementLayouts = () => {
    for (const p of Object.values(before.placements)) ids.add(p.layoutId);
    for (const p of Object.values(after.placements)) ids.add(p.layoutId);
  };
  for (const { path } of patches) {
    const [root, id] = path;
    if (root === 'placements') {
      if (typeof id === 'string') {
        const b = before.placements[id];
        const a = after.placements[id];
        if (b) ids.add(b.layoutId);
        if (a) ids.add(a.layoutId);
      } else addAllPlacementLayouts();
    } else if (root === 'layouts') {
      if (typeof id === 'string') ids.add(id);
      else {
        for (const l of Object.keys(before.layouts)) ids.add(l);
        for (const l of Object.keys(after.layouts)) ids.add(l);
      }
    }
  }
  return [...ids];
}

function firstLayout(doc: ProjectDoc, among: readonly Id[]): Id | null {
  let best: { id: Id; order: number } | null = null;
  for (const id of among) {
    const layout = doc.layouts[id];
    if (layout && (!best || layout.sortOrder < best.order)) best = { id, order: layout.sortOrder };
  }
  return best?.id ?? null;
}

/**
 * R-05b: the layout to activate after undo/redo of `step` (`doc` is the document after it), or null to leave the
 * active layout alone. A step that touches several layouts switches only if the active one is not among them. If
 * the active layout no longer exists, falls back to an affected layout and finally to the first layout.
 */
export function layoutToActivate(step: HistoryStep, activeLayoutId: Id | null, doc: ProjectDoc): Id | null {
  const affected = firstLayout(doc, step.affectedLayoutIds);
  const activeExists = activeLayoutId !== null && activeLayoutId in doc.layouts;
  if (activeExists) {
    if (affected === null || step.affectedLayoutIds.includes(activeLayoutId)) return null;
    return affected;
  }
  return affected ?? firstLayout(doc, Object.keys(doc.layouts));
}
