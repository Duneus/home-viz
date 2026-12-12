import type { Arbitrary } from 'fast-check';
import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

/** Random sequences over WP-08's own ops (items and layouts). Each step mutates a draft. */
export type ItemOpStep = { label: string; apply(doc: ProjectDoc): void };

export const itemOpSequence: (doc: ProjectDoc) => Arbitrary<ItemOpStep[]> = () =>
  notImplemented('itemOpSequence', 'WP-08');
