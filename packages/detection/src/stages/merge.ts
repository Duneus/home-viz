import { notImplemented, type Vec2 } from '@hvm/domain';
import type { GrayImage } from '../types';
import type { RawSegment } from './segments';

/** Bridged gap (§4.3 7), stored as ABSOLUTE work-px endpoints so trimming a segment's ends cannot shift it. */
export interface GapPx {
  segId: number;
  p0: Vec2;
  p1: Vec2;
  guessedType: 'door' | 'window';
}

/** §4.3 7 */
export const mergeAndBridge: (
  segs: RawSegment[],
  o: { T: number; cmPerWorkPx: number; gray: GrayImage },
) => { segments: RawSegment[]; gaps: GapPx[] } = () => notImplemented('mergeAndBridge', 'WP-04b');
