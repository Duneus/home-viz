import type { Layer } from '../types';

/** Dashed suggested openings; never drawn when `decor` is set (R-21). */
export const suggestedOpeningsLayer: Layer = {
  id: 'suggestedOpenings',
  target: 'scene',
  draw() {
    // WP-20: scaffold, draws nothing yet
  },
};
