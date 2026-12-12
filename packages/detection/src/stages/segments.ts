import { notImplemented, type Vec2 } from '@hvm/domain';
import type { FloatField, Mask } from '../types';
import type { Polyline } from './trace';

export interface RawSegment {
  id: number; // stable across merge/join/prune (new ids for fused segments)
  a: Vec2;
  b: Vec2;
  thicknessPx: number;
  thicknessCv: number;
  support: number;
}

/** RDP epsilon 0.4T, +-3 deg regularize, drop > max, extend ends T/2. */
export const extractSegments: (
  lines: Polyline[],
  dt: FloatField,
  wallMask: Mask,
  o: { T: number; theta0Deg: number; maxThicknessPx: number },
) => RawSegment[] = () => notImplemented('extractSegments', 'WP-04b');
