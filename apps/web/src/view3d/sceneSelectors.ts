import type { Id, Placement, Warning } from '@hvm/domain';
import { selectActivePlacements, selectGeometry, selectRenderDoc, selectWarnings } from '../store/selectors';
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

const NO_WARNED: ReadonlySet<Id> = new Set();

const warnedIdsOf = memoLast((warnings: ReadonlyMap<Id, Warning[]>): ReadonlySet<Id> => {
  const ids = new Set<Id>();
  for (const [id, list] of warnings) if (list.length > 0) ids.add(id);
  return ids.size === 0 ? NO_WARNED : ids;
});

/**
 * Placements to tint red (R-50). The warning engine (WP-07) is a stub until it merges; until then nothing is
 * tinted instead of the whole scene failing.
 */
export function selectWarnedIds(s: AppState): ReadonlySet<Id> {
  try {
    return warnedIdsOf(selectWarnings(s));
  } catch {
    return NO_WARNED;
  }
}

export type ItemInputs = readonly [placements: readonly Placement[], warned: ReadonlySet<Id>];

/** Placements and warned ids of the active layout: the only inputs of every item layer (a stable-identity tuple source). */
export const selectItemInputs = (s: AppState): ItemInputs => [selectActivePlacements(s), selectWarnedIds(s)];
