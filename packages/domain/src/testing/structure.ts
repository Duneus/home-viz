import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

const WP = 'WP-01';

/** Deterministic structure fixtures (fixed ids). Exposed through `fixtureDoc` in ./index. */
export const structureFixtures: {
  empty(): ProjectDoc;
  lRoom(): ProjectDoc;
  tJunction(): ProjectDoc;
  xJunction(): ProjectDoc;
  /** About 20 walls, 4 doors, 3 windows. */
  apartment(): ProjectDoc;
  withSuggestedOpenings(): ProjectDoc;
} = {
  empty: () => notImplemented('fixtureDoc.empty', WP),
  lRoom: () => notImplemented('fixtureDoc.lRoom', WP),
  tJunction: () => notImplemented('fixtureDoc.tJunction', WP),
  xJunction: () => notImplemented('fixtureDoc.xJunction', WP),
  apartment: () => notImplemented('fixtureDoc.apartment', WP),
  withSuggestedOpenings: () => notImplemented('fixtureDoc.withSuggestedOpenings', WP),
};
