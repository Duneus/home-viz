import { notImplemented } from '@hvm/domain';
import type { DetectionResult, Mask } from '../types';
import type { JoinedEnds } from './join';
import type { RawSegment } from './segments';

export const scoreAndClassify: (args: {
  segments: RawSegment[];
  joined: JoinedEnds;
  wallMask: Mask;
  cmPerWorkPx: number;
  overThickRemovedFraction: number;
}) => Pick<DetectionResult, 'outcome' | 'failureReason' | 'suggestions' | 'stats'> & {
  confidence: Map<number, number>;
} = () => notImplemented('scoreAndClassify', 'WP-04b');
