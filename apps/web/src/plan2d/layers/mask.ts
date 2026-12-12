import type { Layer } from '../types';

/** "Show what the detector sees" overlay. */
export const maskLayer: Layer = {
  id: 'mask',
  target: 'scene',
  draw() {
    // WP-21: scaffold, draws nothing yet
  },
};
