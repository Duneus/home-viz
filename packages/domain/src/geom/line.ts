import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

export interface LineLike {
  point: Vec2;
  dir: Vec2;
}

/** Infinite-line intersection; null when the lines are parallel (|cross| below `parallelEps`). */
export const intersectLines: (l1: LineLike, l2: LineLike, parallelEps?: number) => Vec2 | null = () =>
  notImplemented('intersectLines', WP);
