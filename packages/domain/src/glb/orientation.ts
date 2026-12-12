import { notImplemented } from '../model/errors';
import type { Quat } from '../model/types';

const WP = 'WP-05';

/** The 24 axis-aligned rotations, ORIENTATIONS[0] = identity. WP-05 fills this; empty until then. */
export const ORIENTATIONS: readonly Quat[] = [];

/**
 * One button press: 90 deg about a WORLD axis, applied after the previous ones: q' = r * q. Result is snapped to
 * the nearest member of ORIENTATIONS by |dot| (q and -q are the same rotation; kills float drift).
 */
export const rotateOrientation: (q: Quat, axis: 'x' | 'y' | 'z', dir: 1 | -1) => Quat = () =>
  notImplemented('rotateOrientation', WP);
export const snapToOrientation: (q: Quat) => Quat = () => notImplemented('snapToOrientation', WP);
