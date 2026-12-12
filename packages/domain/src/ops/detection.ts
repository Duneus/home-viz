import { DomainError } from '../model/errors';
import { DOMINANT_ANGLE_DEG_RANGE, WALL_THICKNESS_RANGE } from '../model/limits';
import type { Id, Opening, ProjectDoc, Vec2 } from '../model/types';
import { commitInsert, planInsertWalls } from '../walls/edit';
import { tryPlaceOpening, validateNewOpening } from './openings';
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

/** StructureReport plus the proposal openings that were not written (their wall was dropped, or no room). */
export interface AcceptReport extends StructureReport {
  skippedOpeningIds: Id[];
}

/** Degrees into [0, 90). */
const toDominantAngle = (deg: number): number => {
  const r = ((deg % 90) + 90) % 90;
  return r >= DOMINANT_ANGLE_DEG_RANGE[1] ? 0 : r;
};

/**
 * addWalls (source 'auto') + placeOpening each (openings whose wall was dropped are dropped; NO_ROOM ones are
 * skipped and reported); on the FIRST accept only, sets defaultWallThicknessCm, dominantAngleDeg and
 * firstDetectionAccepted. Never modifies existing walls (R-20). The caller re-runs filterAgainstExisting against
 * the CURRENT document first (A§7.10).
 *
 * Atomic: the whole input is validated before anything is written (a duplicate wall or opening id, a non-finite or
 * out-of-world coordinate, an invalid opening field throw and change nothing). Stale-proposal rule: an opening whose
 * wall is not one of the walls written by this accept (dropped as too short, or filtered away) is skipped, never
 * attached to another wall. A first accept that writes no wall does not consume the "first" flag. Wall thickness
 * outside [2, 100] is clamped (reported in clampedWallIds); openings are written in (wall, offset) order.
 */
export function acceptDetection(doc: ProjectDoc, input: AcceptInput): AcceptReport {
  const plan = planInsertWalls(
    doc,
    input.walls.map((w) => ({ id: w.id, a: w.a, b: w.b, thicknessCm: w.thicknessCm, confidence: w.confidence })),
    {
      source: 'auto',
      thicknessCm: doc.settings.defaultWallThicknessCm,
      heightCm: doc.settings.defaultWallHeightCm,
      detectionRunId: input.runId,
    },
  );

  const firstAccept = !doc.settings.firstDetectionAccepted && plan.added.length > 0;
  let thicknessCm = 0;
  let dominantAngleDeg = 0;
  if (firstAccept) {
    if (!Number.isFinite(input.medianThicknessCm) || !Number.isFinite(input.dominantAngleDeg)) {
      throw new DomainError('INVALID_ARGUMENT', 'median thickness and dominant angle must be finite');
    }
    thicknessCm = Math.min(WALL_THICKNESS_RANGE[1], Math.max(WALL_THICKNESS_RANGE[0], input.medianThicknessCm));
    dominantAngleDeg = toDominantAngle(input.dominantAngleDeg);
  }

  const openingIds = new Set<Id>();
  for (const o of input.openings) {
    if (o.id in doc.openings || openingIds.has(o.id)) throw new DomainError('INVALID_ARGUMENT', `opening id ${o.id}`);
    openingIds.add(o.id);
    validateNewOpening(o);
  }

  const written = new Set(plan.added);
  const report: AcceptReport = { ...commitInsert(doc, plan), skippedOpeningIds: [] };
  if (firstAccept) {
    doc.settings.defaultWallThicknessCm = thicknessCm;
    doc.settings.dominantAngleDeg = dominantAngleDeg;
    doc.settings.firstDetectionAccepted = true;
  }
  const ordered = [...input.openings].sort(
    (p, q) => (p.wallId < q.wallId ? -1 : p.wallId > q.wallId ? 1 : 0) || p.offsetCm - q.offsetCm,
  );
  for (const o of ordered) {
    if (!written.has(o.wallId) || !tryPlaceOpening(doc, o)) report.skippedOpeningIds.push(o.id);
  }
  return report;
}
