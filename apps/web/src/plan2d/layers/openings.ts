import type { Layer } from '../types';

/** Doors (gap + leaf + arc) and windows (gap + double line). */
export const openingsLayer: Layer = {
  id: 'openings',
  target: 'scene',
  draw() {
    // WP-20: scaffold, draws nothing yet
  },
};
