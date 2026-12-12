import { notImplemented } from '../model/errors';
import type { Id, Layout, ProjectDoc } from '../model/types';

const WP = 'WP-08';

export const createLayout: (doc: ProjectDoc, l: Layout) => void = () => notImplemented('createLayout', WP);
/** Keeps lineageId (R-59). */
export const duplicateLayout: (doc: ProjectDoc, sourceId: Id, target: Layout, idMap: Record<Id, Id>) => void = () =>
  notImplemented('duplicateLayout', WP);
export const renameLayout: (doc: ProjectDoc, id: Id, name: string) => void = () => notImplemented('renameLayout', WP);
/** DomainError('LAST_LAYOUT') if only one; cascades placements. */
export const deleteLayout: (doc: ProjectDoc, id: Id) => void = () => notImplemented('deleteLayout', WP);
