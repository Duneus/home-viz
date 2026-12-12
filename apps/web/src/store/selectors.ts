import {
  type Calibration,
  computeLayoutWarnings,
  type Id,
  type Placement,
  type ProjectDoc,
  type WallGeometry,
  type Warning,
  wallGeometryCached,
  warningsByPlacement,
} from '@hvm/domain';
import { calibrationScale } from './docSlice';
import type { Gesture } from './gesture';
import type { AppState } from './store';

/** Single-entry memo on the identity of every argument. */
function memoLast<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | null = null;
  return (...args) => {
    if (last && last.args.length === args.length && last.args.every((a, i) => a === args[i])) return last.result;
    const result = fn(...args);
    last = { args, result };
    return result;
  };
}

/** `s.gesture?.preview ?? s.doc`: every view renders this. */
export const selectRenderDoc = (s: AppState): ProjectDoc => s.gesture?.preview ?? s.doc;

const geometryOf = memoLast((walls: ProjectDoc['walls'], openings: ProjectDoc['openings']) =>
  wallGeometryCached(walls, openings),
);

/** `wallGeometryCached(renderDoc.walls, renderDoc.openings)`. */
export const selectGeometry = (s: AppState): WallGeometry => {
  const d = selectRenderDoc(s);
  return geometryOf(d.walls, d.openings);
};

const activePlacements = memoLast((placements: ProjectDoc['placements'], layoutId: Id | null): Placement[] =>
  layoutId === null
    ? []
    : Object.values(placements)
        .filter((p) => p.layoutId === layoutId)
        .sort((a, b) => a.sortIndex - b.sortIndex),
);

/** Placements of `view.activeLayoutId`, sorted by `sortIndex`. */
export const selectActivePlacements = (s: AppState): Placement[] =>
  activePlacements(selectRenderDoc(s).placements, s.view.activeLayoutId);

const committedWarnings = memoLast((doc: ProjectDoc, layoutId: Id | null): readonly Warning[] =>
  layoutId === null ? [] : computeLayoutWarnings(doc, layoutId, wallGeometryCached(doc.walls, doc.openings)),
);

const ITEM_GESTURES: ReadonlySet<Gesture['kind']> = new Set(['item-drag', 'item-rotate', 'item-drop']);

/** Committed warnings with the dragged items' entries (on either side of a pair) replaced by the gesture's. */
const gestureWarnings = memoLast(
  (committed: readonly Warning[], subjectIds: readonly Id[], live: readonly Warning[]) => {
    const dragged = new Set(subjectIds);
    const kept = committed.filter((w) => !dragged.has(w.placementId) && !dragged.has(w.otherId));
    return warningsByPlacement([...kept, ...live]);
  },
);

const committedMap = memoLast((list: readonly Warning[]) => warningsByPlacement(list));

/**
 * Committed doc: computeLayoutWarnings (full pass, memoized); during an item gesture: committed warnings with the
 * dragged items' entries replaced by gesture.meta.warnings (symmetric, A§7.3).
 */
export const selectWarnings = (s: AppState): ReadonlyMap<string, Warning[]> => {
  const committed = committedWarnings(s.doc, s.view.activeLayoutId);
  const g = s.gesture;
  if (g && ITEM_GESTURES.has(g.kind)) return gestureWarnings(committed, g.subjectIds, g.meta.warnings);
  return committedMap(committed);
};

/** `cmPerPx(doc.calibration)` or null. */
export const selectCmPerPx = (s: AppState): number | null => calibrationScale(s.doc.calibration);

/** `doc.calibration`, for components that only need to know whether the scale is set. */
export const selectCalibration = (s: AppState): Calibration | null => s.doc.calibration;
