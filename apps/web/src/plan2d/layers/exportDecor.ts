import type { Layer } from '../types';

/** Export decoration: title, scale bar, numbered legend. */
export const exportDecorLayer: Layer = {
  id: 'exportDecor',
  target: 'scene',
  draw() {
    // WP-40: scaffold, draws nothing yet
  },
};
