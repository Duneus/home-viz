import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-05';

export interface Pose {
  xCm: number;
  yCm: number;
  rotationDeg: number;
}
export interface ItemBox {
  widthCm: number;
  depthCm: number;
  heightCm: number;
  elevationCm: number;
}

/** Order: back-left, back-right, front-right, front-left (local (-W/2,-D/2), (W/2,-D/2), (W/2,D/2), (-W/2,D/2)). */
export const footprintCorners: (box: Pick<ItemBox, 'widthCm' | 'depthCm'>, pose: Pose) => [Vec2, Vec2, Vec2, Vec2] =
  () => notImplemented('footprintCorners', WP);
export const frontTick: (box: Pick<ItemBox, 'widthCm' | 'depthCm'>, pose: Pose) => { a: Vec2; b: Vec2 } = () =>
  notImplemented('frontTick', WP);
export const localToWorld: (pose: Pose, p: Vec2) => Vec2 = () => notImplemented('localToWorld', WP);
export const worldToLocal: (pose: Pose, p: Vec2) => Vec2 = () => notImplemented('worldToLocal', WP);
export const lockedResize: (
  base: { w: number; d: number; h: number },
  changed: 'w' | 'd' | 'h',
  value: number,
) => { w: number; d: number; h: number } = () => notImplemented('lockedResize', WP);
