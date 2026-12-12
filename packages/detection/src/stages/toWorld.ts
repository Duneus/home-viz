import { notImplemented } from '@hvm/domain';
import type { DetectionResult, WorkToWorld } from '../types';
import type { JoinedEnds } from './join';
import type { GapPx } from './merge';
import type { RawSegment } from './segments';

/**
 * Work px -> world cm. A gap becomes offsetCm = projection of its midpoint onto the final segment,
 * widthCm = |p1 - p0|.
 */
export const toWorld: (args: {
  segments: RawSegment[];
  joinedEnds: JoinedEnds;
  confidence: Map<number, number>;
  gaps: GapPx[];
  map: WorkToWorld;
}) => Pick<DetectionResult, 'walls' | 'openings'> = () => notImplemented('toWorld', 'WP-04b');
