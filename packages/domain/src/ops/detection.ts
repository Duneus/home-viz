import { notImplemented } from '../model/errors';
import type { Id, Opening, ProjectDoc, Vec2 } from '../model/types';
import type { StructureReport } from './walls';

/** R-17, R-20, §4.7 */
export interface AcceptInput {
  runId: Id | null;
  walls: { id: Id; a: Vec2; b: Vec2; thicknessCm: number; confidence: number }[];
  /** status 'suggested', ids pre-allocated, wallId -> new wall ids, offsetCm = centre (A§5.2). */
  openings: Opening[];
  /**
   * LENGTH-WEIGHTED MEDIAN of the accepted walls' thicknesses, computed in apps/web detection/toAcceptInput.ts
   * (WP-21), not stats.typicalThicknessCm (which is a mode).
   */
  medianThicknessCm: number;
  dominantAngleDeg: number;
}

/**
 * addWalls (source 'auto') + placeOpening each (openings whose wall was dropped are dropped; NO_ROOM ones are
 * skipped and reported); on the FIRST accept only, sets defaultWallThicknessCm, dominantAngleDeg and
 * firstDetectionAccepted. Never modifies existing walls (R-20). The caller re-runs filterAgainstExisting against
 * the CURRENT document first (A§7.10).
 */
export const acceptDetection: (doc: ProjectDoc, input: AcceptInput) => StructureReport = () =>
  notImplemented('acceptDetection', 'WP-06');
