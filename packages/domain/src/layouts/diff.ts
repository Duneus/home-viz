import { notImplemented } from '../model/errors';
import type { Placement } from '../model/types';

export interface LayoutDiff {
  onlyA: Placement[];
  onlyB: Placement[];
  changed: { a: Placement; b: Placement; moved: boolean; rotated: boolean; resized: boolean }[]; // > 1 cm / > 0.5 deg
  unchanged: { a: Placement; b: Placement }[];
}

/** Match by equal lineageId; duplicates of a lineageId within a layout pair in sortIndex order. */
export const diffLayouts: (a: readonly Placement[], b: readonly Placement[]) => LayoutDiff = () =>
  notImplemented('diffLayouts', 'WP-08');
