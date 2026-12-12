import { notImplemented } from '../model/errors';
import type { Vec2 } from '../model/types';

const WP = 'WP-01';

/** Ear clipping; returns triangles (each 3 points). Fallback for non-convex blocker halves. */
export const earClip: (poly: readonly Vec2[]) => Vec2[][] = () => notImplemented('earClip', WP);
