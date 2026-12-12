import type { Layer } from '../types';

/** Compare: only-in-A red, only-in-B green, changed amber. */
export const diffLayer: Layer = {
  id: 'diff',
  target: 'scene',
  draw() {
    // WP-42: scaffold, draws nothing yet
  },
};
