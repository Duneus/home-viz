import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

const WP = 'WP-08';

export const layoutFixtures: {
  twoLayouts(): ProjectDoc;
  threeLayoutLineage(): ProjectDoc;
} = {
  twoLayouts: () => notImplemented('fixtureDoc.twoLayouts', WP),
  threeLayoutLineage: () => notImplemented('fixtureDoc.threeLayoutLineage', WP),
};
