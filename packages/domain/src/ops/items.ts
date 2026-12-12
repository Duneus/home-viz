import type { Pose } from '../items/footprint';
import { notImplemented } from '../model/errors';
import type { Id, Placement, ProjectDoc } from '../model/types';

const WP = 'WP-08';

export type PlacementPatch = Partial<Omit<Placement, 'id' | 'layoutId' | 'lineageId'>>;

export const addPlacements: (doc: ProjectDoc, ps: Placement[]) => void = () => notImplemented('addPlacements', WP);
export const updatePlacements: (doc: ProjectDoc, patches: Record<Id, PlacementPatch>) => void = () =>
  notImplemented('updatePlacements', WP);
/** Drags, nudges. */
export const setPoses: (doc: ProjectDoc, poses: Record<Id, Pose>) => void = () => notImplemented('setPoses', WP);
export const rotatePlacements: (doc: ProjectDoc, ids: Id[], deltaDeg: number, pivot: 'each' | 'group') => void = () =>
  notImplemented('rotatePlacements', WP);
/** offsetCm defaults to 20. */
export const duplicatePlacements: (
  doc: ProjectDoc,
  copies: { sourceId: Id; newId: Id; newLineageId: Id }[],
  offsetCm?: number,
) => void = () => notImplemented('duplicatePlacements', WP);
export const deletePlacements: (doc: ProjectDoc, ids: Id[]) => void = () => notImplemented('deletePlacements', WP);
