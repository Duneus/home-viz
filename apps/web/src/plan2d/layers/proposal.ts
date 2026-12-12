import type { Layer } from '../types';

/** Detection proposal: blue; low confidence orange dashed; dangling ends red dots. */
export const proposalLayer: Layer = {
  id: 'proposal',
  target: 'scene',
  draw() {
    // WP-21: scaffold, draws nothing yet
  },
};
