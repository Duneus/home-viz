import { ITEM_DEPTH_RANGE, ITEM_HEIGHT_RANGE, ITEM_WIDTH_RANGE } from '../model/limits';
import type { Vec2 } from '../model/types';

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

type Footprint = Pick<ItemBox, 'widthCm' | 'depthCm'>;

/** Longest front tick, cm (it is shortened for small items). */
const FRONT_TICK_MAX_CM = 12;

/** Local (item frame, +y = front) to world: rotate clockwise on screen by rotationDeg, then translate. */
export function localToWorld(pose: Pose, p: Vec2): Vec2 {
  const t = (pose.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: pose.xCm + p.x * c - p.y * s, y: pose.yCm + p.x * s + p.y * c };
}

export function worldToLocal(pose: Pose, p: Vec2): Vec2 {
  const t = (pose.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const dx = p.x - pose.xCm;
  const dy = p.y - pose.yCm;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Order: back-left, back-right, front-right, front-left (local (-W/2,-D/2), (W/2,-D/2), (W/2,D/2), (-W/2,D/2)). */
export function footprintCorners(box: Footprint, pose: Pose): [Vec2, Vec2, Vec2, Vec2] {
  const hw = box.widthCm / 2;
  const hd = box.depthCm / 2;
  return [
    localToWorld(pose, { x: -hw, y: -hd }),
    localToWorld(pose, { x: hw, y: -hd }),
    localToWorld(pose, { x: hw, y: hd }),
    localToWorld(pose, { x: -hw, y: hd }),
  ];
}

/**
 * The front tick (R-32): a segment from the middle of the front edge (a) pointing into the footprint (b).
 * Its length is min(12 cm, a quarter of the smaller side).
 */
export function frontTick(box: Footprint, pose: Pose): { a: Vec2; b: Vec2 } {
  const hd = box.depthCm / 2;
  const length = Math.min(FRONT_TICK_MAX_CM, Math.min(box.widthCm, box.depthCm) / 4);
  return {
    a: localToWorld(pose, { x: 0, y: hd }),
    b: localToWorld(pose, { x: 0, y: hd - length }),
  };
}

/**
 * Proportional resize (lock proportions): scales all three dimensions so that `changed` becomes `value`.
 * The factor is limited so that every dimension stays inside its item range (W, D [10, 2000], H [1, 500]);
 * then the changed dimension may differ from `value`. A non-positive or non-finite request returns `base`.
 */
export function lockedResize(
  base: { w: number; d: number; h: number },
  changed: 'w' | 'd' | 'h',
  value: number,
): { w: number; d: number; h: number } {
  if (!(value > 0) || !Number.isFinite(value) || !(base.w > 0) || !(base.d > 0) || !(base.h > 0)) return { ...base };
  let k = value / base[changed];
  const axes = [
    { v: base.w, range: ITEM_WIDTH_RANGE },
    { v: base.d, range: ITEM_DEPTH_RANGE },
    { v: base.h, range: ITEM_HEIGHT_RANGE },
  ];
  const lo = Math.max(...axes.map((a) => a.range[0] / a.v));
  const hi = Math.min(...axes.map((a) => a.range[1] / a.v));
  k = lo > hi ? k : Math.min(hi, Math.max(lo, k));
  const result = { w: base.w * k, d: base.d * k, h: base.h * k };
  if (changed === 'w' && k === value / base.w) result.w = value;
  if (changed === 'd' && k === value / base.d) result.d = value;
  if (changed === 'h' && k === value / base.h) result.h = value;
  return result;
}
