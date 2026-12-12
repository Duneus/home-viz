import type { Placement } from '../model/types';

export interface LayoutDiff {
  onlyA: Placement[];
  onlyB: Placement[];
  changed: { a: Placement; b: Placement; moved: boolean; rotated: boolean; resized: boolean }[]; // > 1 cm / > 0.5 deg
  unchanged: { a: Placement; b: Placement }[];
}

/** Thresholds of R-60. */
export const DIFF_DISTANCE_CM = 1;
export const DIFF_ANGLE_DEG = 0.5;

const bySortIndex = (p: Placement, q: Placement) =>
  p.sortIndex - q.sortIndex || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0);

function groupByLineage(ps: readonly Placement[]): Map<string, Placement[]> {
  const groups = new Map<string, Placement[]>();
  for (const p of [...ps].sort(bySortIndex)) {
    const g = groups.get(p.lineageId);
    if (g) g.push(p);
    else groups.set(p.lineageId, [p]);
  }
  return groups;
}

/** Smallest absolute difference of two angles, degrees in [0, 180]. */
function angleBetween(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Match by equal lineageId; several placements of one lineage within a layout pair in sortIndex order, the surplus is
 * only-in-A / only-in-B. Results are ordered by sortIndex (of A for pairs and only-A, of B for only-B).
 */
export function diffLayouts(a: readonly Placement[], b: readonly Placement[]): LayoutDiff {
  const groupsA = groupByLineage(a);
  const groupsB = groupByLineage(b);
  const diff: LayoutDiff = { onlyA: [], onlyB: [], changed: [], unchanged: [] };

  for (const [lineage, listA] of groupsA) {
    const listB = groupsB.get(lineage) ?? [];
    listA.forEach((pa, i) => {
      const pb = listB[i];
      if (!pb) {
        diff.onlyA.push(pa);
        return;
      }
      const moved = Math.hypot(pa.xCm - pb.xCm, pa.yCm - pb.yCm) > DIFF_DISTANCE_CM;
      const rotated = angleBetween(pa.rotationDeg, pb.rotationDeg) > DIFF_ANGLE_DEG;
      const resized =
        Math.abs(pa.widthCm - pb.widthCm) > DIFF_DISTANCE_CM ||
        Math.abs(pa.depthCm - pb.depthCm) > DIFF_DISTANCE_CM ||
        Math.abs(pa.heightCm - pb.heightCm) > DIFF_DISTANCE_CM;
      if (moved || rotated || resized) diff.changed.push({ a: pa, b: pb, moved, rotated, resized });
      else diff.unchanged.push({ a: pa, b: pb });
    });
  }
  for (const [lineage, listB] of groupsB) {
    const matched = groupsA.get(lineage)?.length ?? 0;
    diff.onlyB.push(...listB.slice(matched));
  }

  diff.onlyA.sort(bySortIndex);
  diff.onlyB.sort(bySortIndex);
  const pairOrder = (x: { a: Placement }, y: { a: Placement }) => bySortIndex(x.a, y.a);
  diff.changed.sort(pairOrder);
  diff.unchanged.sort(pairOrder);
  return diff;
}
