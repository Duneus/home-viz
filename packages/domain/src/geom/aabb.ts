import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

export interface Aabb {
  min: Vec2;
  max: Vec2;
}

export const aabbOfPoints: (pts: readonly Vec2[]) => Aabb = () => notImplemented('aabbOfPoints', WP);
export const aabbOverlap: (a: Aabb, b: Aabb, marginCm?: number) => boolean = () => notImplemented('aabbOverlap', WP);
export const aabbUnion: (a: Aabb, b: Aabb) => Aabb = () => notImplemented('aabbUnion', WP);
