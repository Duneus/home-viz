import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

const WP = 'WP-07';

export interface BlockingSegment {
  p: Vec2;
  q: Vec2;
}

/** Faces; windows block, doors/passages don't. */
export const walkBlockingSegments: (geo: WallGeometry) => BlockingSegment[] = () =>
  notImplemented('walkBlockingSegments', WP);
/** Slides along walls. */
export const walkStep: (pos: Vec2, delta: Vec2, radiusCm: number, segs: readonly BlockingSegment[]) => Vec2 = () =>
  notImplemented('walkStep', WP);
