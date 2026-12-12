import type { Arbitrary } from 'fast-check';
import { notImplemented } from '../model/errors';
import type { ProjectDoc, Wall } from '../model/types';
import type { WallNode } from '../walls/topology';

const WP = 'WP-01';

/** fast-check arbitraries for geometry properties (A§9.2). */
export const arbitraries: {
  wall(): Arbitrary<Wall>;
  node(): Arbitrary<WallNode>;
  doc(): Arbitrary<ProjectDoc>;
} = {
  wall: () => notImplemented('arbitraries.wall', WP),
  node: () => notImplemented('arbitraries.node', WP),
  doc: () => notImplemented('arbitraries.doc', WP),
};
