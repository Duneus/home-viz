import { notImplemented } from '../model/errors';
import type { Id, Opening, ProjectDoc, Vec2, Wall } from '../model/types';
import type { WallGeometry } from './geometry';
import type { ClearSpan } from './query';

const WP = 'WP-01';

/** Clamp one opening into its wall's clear span keeping >= MIN_OPENING_GAP_CM to neighbours; null if no room. */
export const fitOpening: (
  o: Opening,
  span: ClearSpan,
  others: readonly Opening[],
) => { offsetCm: number; widthCm: number } | null = () => notImplemented('fitOpening', WP);

/** R-25 on a draft: shrink openings that no longer fit; delete those that would be < MIN_OPENING_WIDTH_CM. */
export const refitOpenings: (doc: ProjectDoc, wallIds?: Id[]) => { shrunkOpeningIds: Id[]; deletedOpeningIds: Id[] } =
  () => notImplemented('refitOpenings', WP);

export const pointOnWall: (wall: Wall, sCm: number, side?: 'left' | 'right' | 'centre') => Vec2 = () =>
  notImplemented('pointOnWall', WP);

export interface DoorSwing {
  openingId: Id;
  hinge: Vec2; // on the swing-side face at the hinge end of the opening
  radiusCm: number; // = opening width
  closedDir: Vec2; // along the wall, from hinge toward the other jamb
  openDir: Vec2; // perpendicular, toward the swing side
  sector: Vec2[]; // quarter-disc polygon (hinge + 16 arc points) for R-48 and 2D drawing
}

export const doorSwing: (geo: WallGeometry, wall: Wall, opening: Opening) => DoorSwing = () =>
  notImplemented('doorSwing', WP);
