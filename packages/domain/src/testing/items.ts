import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

const WP = 'WP-05';

export const itemFixtures: {
  /** apartment + n placements incl. all catalog types */
  furnished(n: number): ProjectDoc;
  /** 150 walls, 200 placements incl. 20 model placements (N-01) */
  n01(): ProjectDoc;
} = {
  furnished: () => notImplemented('fixtureDoc.furnished', WP),
  n01: () => notImplemented('fixtureDoc.n01', WP),
};
