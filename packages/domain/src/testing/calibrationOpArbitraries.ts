import type { Arbitrary } from 'fast-check';
import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

/** Mixed all-ops sequences including rescale (WP-10c, the last package that provides domain ops). */
export type MixedOpStep = { label: string; apply(doc: ProjectDoc): void };

export const mixedOpSequence: (doc: ProjectDoc) => Arbitrary<MixedOpStep[]> = () =>
  notImplemented('mixedOpSequence', 'WP-10c');
