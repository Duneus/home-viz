import { notImplemented } from '@hvm/domain';
import type { GapPx } from './merge';
import type { RawSegment } from './segments';

/** Keyed by segment id. */
export type JoinedEnds = Map<number, { a: boolean; b: boolean }>;

/** §4.3 8-9 (prune drops gaps of pruned segs). */
export const joinCorners: (
  segs: RawSegment[],
  gaps: GapPx[],
  o: { T: number; cmPerWorkPx: number },
) => { segments: RawSegment[]; gaps: GapPx[]; joinedEnds: JoinedEnds } = () => notImplemented('joinCorners', 'WP-04b');
