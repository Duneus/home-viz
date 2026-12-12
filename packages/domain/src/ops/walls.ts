import { notImplemented } from '../model/errors';
import type { Id, ProjectDoc, Vec2, WallSource } from '../model/types';
import type { EndRef } from '../walls/topology';

const WP = 'WP-06';

export interface StructureReport {
  shrunkOpeningIds: Id[]; // R-25 shrink
  deletedOpeningIds: Id[]; // R-25 delete (< 30 cm) -> undoable toast
  clampedWallIds: Id[]; // thickness clamp (recalibration)
  detachedEnds: EndRef[]; // tees broken because projection missed the host (§2.1d)
  droppedWallIds: Id[]; // walls not written / deleted because shorter than MIN_WALL_LENGTH_CM
}
export interface NewWall {
  id: Id;
  a: Vec2;
  b: Vec2;
}
export interface AddWallsOptions {
  source?: WallSource;
  thicknessCm?: number;
  heightCm?: number;
  detectionRunId?: Id | null;
  confidence?: Record<Id, number>;
}

/**
 * Endpoints within JOIN_TOLERANCE_CM of existing endpoints are written with exactly equal coordinates; within
 * tolerance of a centre-line they are projected onto it (tee). Skips walls shorter than MIN_WALL_LENGTH_CM
 * (listed in droppedWallIds).
 */
export const addWalls: (doc: ProjectDoc, walls: NewWall[], opts?: AddWallsOptions) => StructureReport = () =>
  notImplemented('addWalls', WP);
/**
 * detach=false: every endpoint joined to a moved one moves too; tees on moved hosts are re-projected along their
 * own wall direction (§2.1d). detach=true (Alt): only the given endpoints move.
 */
export const moveEndpoints: (
  doc: ProjectDoc,
  refs: EndRef[],
  delta: Vec2,
  opts: { detach: boolean },
) => StructureReport = () => notImplemented('moveEndpoints', WP);
/**
 * A moved wall's own T-attached end is re-projected onto its (unmoved) host along the moved wall's direction
 * (§2.1d mirrored); if the projection misses the host, the end detaches (reported in detachedEnds).
 */
export const moveWalls: (doc: ProjectDoc, wallIds: Id[], delta: Vec2) => StructureReport = () =>
  notImplemented('moveWalls', WP);
/** a stays fixed, b moves; neighbours at b follow. */
export const setWallLength: (doc: ProjectDoc, wallId: Id, lengthCm: number) => StructureReport = () =>
  notImplemented('setWallLength', WP);
export const setWallProps: (
  doc: ProjectDoc,
  wallId: Id,
  patch: { thicknessCm?: number; heightCm?: number },
) => StructureReport = () => notImplemented('setWallProps', WP);
export const applyHeightToAllWalls: (doc: ProjectDoc, heightCm: number) => void = () =>
  notImplemented('applyHeightToAllWalls', WP);
/** Should. */
export const splitWall: (doc: ProjectDoc, wallId: Id, sCm: number, newWallId: Id) => StructureReport = () =>
  notImplemented('splitWall', WP);
/** Cascades openings. */
export const deleteStructure: (doc: ProjectDoc, sel: { wallIds: Id[]; openingIds: Id[] }) => void = () =>
  notImplemented('deleteStructure', WP);
