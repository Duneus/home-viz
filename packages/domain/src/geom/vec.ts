import type { Vec2 } from '../model/types';

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);

/** Unit vector; (0, 0) stays (0, 0). */
export function norm(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.y);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

/** Visual left of a direction on screen: (d.y, -d.x). */
export const perpLeft = (d: Vec2): Vec2 => ({ x: d.y, y: -d.x });

/** Rotation by `deg` in plan coordinates (clockwise on screen, y down): R(t) = [[cos, -sin], [sin, cos]]. */
export function rotateDeg(a: Vec2, deg: number): Vec2 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: c * a.x - s * a.y, y: s * a.x + c * a.y };
}

export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export const approxEq = (a: Vec2, b: Vec2, epsCm = 1e-6): boolean =>
  Math.abs(a.x - b.x) <= epsCm && Math.abs(a.y - b.y) <= epsCm;
