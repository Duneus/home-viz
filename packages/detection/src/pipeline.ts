import { notImplemented } from '@hvm/domain';
import type { DetectionHooks, DetectionInput, DetectionResult } from './types';

/** Never throws on bad images: returns a failed result. */
export const runDetection: (input: DetectionInput, hooks?: DetectionHooks) => DetectionResult = () =>
  notImplemented('runDetection', 'WP-04b');
