import type { Arbitrary } from 'fast-check';
import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

/** Random sequences over WP-06's own ops (structure). Each step mutates a draft. */
export type StructureOpStep = { label: string; apply(doc: ProjectDoc): void };

export const structureOpSequence: (doc: ProjectDoc) => Arbitrary<StructureOpStep[]> = () =>
  notImplemented('structureOpSequence', 'WP-06');
