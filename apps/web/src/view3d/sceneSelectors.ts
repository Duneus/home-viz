import type { Id, Placement, Warning } from '@hvm/domain';
import {
  selectActivePlacements,
  selectCmPerPx,
  selectGeometry,
  selectRenderDoc,
  selectWarnings,
} from '../store/selectors';
import type { AppState } from '../store/store';
import { type Bounds3, sceneBounds } from './cameraPresets';

/** Single-entry memo on the identity of every argument (the same idea as the store's own selectors). */
function memoLast<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | null = null;
  return (...args) => {
    if (last && last.args.length === args.length && last.args.every((a, i) => a === args[i])) return last.result;
    const result = fn(...args);
    last = { args, result };
    return result;
  };
}

const boundsOf = memoLast(sceneBounds);

/** Walls and the active layout's items in metres; re-computed only when one of them changes. */
export const selectSceneBounds = (s: AppState): Bounds3 =>
  boundsOf(selectGeometry(s), selectRenderDoc(s).walls, selectActivePlacements(s));

const NO_PLACEMENTS: readonly Placement[] = [];
const framingOf = memoLast(sceneBounds);

/**
 * What the camera presets frame: the apartment. That is the walls' bounds; with no walls, the items; with neither, the
 * plan picture on the floor (otherwise a freshly calibrated project would look at an arbitrary 6 x 4 m box at the
 * origin). The plan sheet itself (title block, margins) is never part of it once there is content.
 */
export const selectFramingBounds = (s: AppState): Bounds3 => {
  const geometry = selectGeometry(s);
  if (Object.keys(geometry.solids).length > 0) return framingOf(geometry, selectRenderDoc(s).walls, NO_PLACEMENTS);
  const placements = selectActivePlacements(s);
  if (placements.length > 0) return framingOf(geometry, selectRenderDoc(s).walls, placements);
  const scale = selectCmPerPx(s);
  if (!s.plan || scale === null) return selectSceneBounds(s);
  return { min: [0, 0, 0], max: [(s.plan.widthPx * scale) / 100, 0.5, (s.plan.heightPx * scale) / 100] };
};

const NO_WARNED: ReadonlySet<Id> = new Set();

const warnedIdsOf = memoLast((warnings: ReadonlyMap<Id, Warning[]>): ReadonlySet<Id> => {
  const ids = new Set<Id>();
  for (const [id, list] of warnings) if (list.length > 0) ids.add(id);
  return ids.size === 0 ? NO_WARNED : ids;
});

/** Placements to tint red (R-50). */
export const selectWarnedIds = (s: AppState): ReadonlySet<Id> => warnedIdsOf(selectWarnings(s));

export type ItemInputs = readonly [placements: readonly Placement[], warned: ReadonlySet<Id>];

/** Placements and warned ids of the active layout: the only inputs of every item layer (a stable-identity tuple source). */
export const selectItemInputs = (s: AppState): ItemInputs => [selectActivePlacements(s), selectWarnedIds(s)];
