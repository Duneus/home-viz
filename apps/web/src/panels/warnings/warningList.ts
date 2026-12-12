import type { Id, Placement, ProjectDoc, Warning } from '@hvm/domain';
import { selectWarnings } from '../../store/selectors';
import type { AppState } from '../../store/store';

export interface WarningEntry {
  /** Stable across frames: kind + the two ids. */
  key: string;
  kind: Warning['kind'];
  /** The item the entry is about (the one a click selects). */
  placementId: Id;
  text: string;
}

const NO_WARNINGS: ReadonlyMap<Id, Warning[]> = new Map();

/** Warnings of the active layout (live during an item gesture); a failing pass must not break the chrome. */
export function selectWarningsSafe(s: AppState): ReadonlyMap<Id, Warning[]> {
  try {
    return selectWarnings(s);
  } catch {
    return NO_WARNINGS;
  }
}

const by = (n: number): string => (n >= 1 ? ` by ${Math.round(n)} cm` : '');

function describe(w: Warning, name: string, placements: ProjectDoc['placements']): string {
  switch (w.kind) {
    case 'item-wall':
      return `${name} overlaps a wall${by(w.depthCm)}`;
    case 'blocks-door':
      return `${name} blocks a door`;
    case 'item-item':
      return `${name} overlaps ${placements[w.otherId]?.name ?? 'another item'}${by(w.depthCm)}`;
  }
}

/**
 * One entry per warning (an item-item pair is listed once, although `warningsByPlacement` lists it on both items),
 * in the order of the items' `sortIndex`.
 */
export function warningEntries(
  warnings: ReadonlyMap<Id, Warning[]>,
  placements: ProjectDoc['placements'],
): WarningEntry[] {
  const out: { entry: WarningEntry; sortIndex: number }[] = [];
  for (const [id, list] of warnings) {
    const p: Placement | undefined = placements[id];
    if (!p) continue;
    for (const w of list) {
      if (w.kind === 'item-item' && w.placementId > w.otherId) continue; // the mirrored copy
      out.push({
        sortIndex: p.sortIndex,
        entry: {
          key: `${w.kind}:${w.placementId}:${w.otherId}`,
          kind: w.kind,
          placementId: w.placementId,
          text: describe(w, p.name, placements),
        },
      });
    }
  }
  return out.sort((a, b) => a.sortIndex - b.sortIndex || (a.entry.key < b.entry.key ? -1 : 1)).map((x) => x.entry);
}

/** "No warnings", "1 warning", "3 warnings". */
export const warningCountText = (count: number): string =>
  count === 0 ? 'No warnings' : `${count} warning${count === 1 ? '' : 's'}`;
