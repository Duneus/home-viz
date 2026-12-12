import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

export const add: (a: Vec2, b: Vec2) => Vec2 = () => notImplemented('add', WP);
export const sub: (a: Vec2, b: Vec2) => Vec2 = () => notImplemented('sub', WP);
export const scale: (a: Vec2, k: number) => Vec2 = () => notImplemented('scale', WP);
export const dot: (a: Vec2, b: Vec2) => number = () => notImplemented('dot', WP);
export const cross: (a: Vec2, b: Vec2) => number = () => notImplemented('cross', WP);
export const len: (a: Vec2) => number = () => notImplemented('len', WP);
/** Unit vector; (0, 0) stays (0, 0). */
export const norm: (a: Vec2) => Vec2 = () => notImplemented('norm', WP);
/** Visual left of a direction on screen: (d.y, -d.x). */
export const perpLeft: (d: Vec2) => Vec2 = () => notImplemented('perpLeft', WP);
/** Rotation by `deg` in plan coordinates (clockwise on screen, y down): R(t) = [[cos, -sin], [sin, cos]]. */
export const rotateDeg: (a: Vec2, deg: number) => Vec2 = () => notImplemented('rotateDeg', WP);
export const lerp: (a: Vec2, b: Vec2, t: number) => Vec2 = () => notImplemented('lerp', WP);
export const approxEq: (a: Vec2, b: Vec2, epsCm?: number) => boolean = () => notImplemented('approxEq', WP);
