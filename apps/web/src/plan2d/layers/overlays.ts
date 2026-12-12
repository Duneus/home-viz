import type { Layer } from '../types';

/** Tool overlays: dispatches per overlay.kind to the draw functions exported by each tool file. */
export const overlaysLayer: Layer = {
  id: 'overlays',
  target: 'scene',
  draw() {
    // WP-10b: scaffold, draws nothing yet
  },
};
