import { calibrationLinePx, cmPerPx } from '../calibration/calibration';
import { DomainError } from '../model/errors';
import { MIN_WALL_LENGTH_CM, WALL_THICKNESS_RANGE, WORLD_EXTENT_CM } from '../model/limits';
import type { Calibration, Id, ProjectDoc, Wall } from '../model/types';
import { beginEdit, emptyReport, setEnd, weldTouched } from '../walls/edit';
import { refitOpenings } from '../walls/openingFit';
import type { StructureReport } from './walls';

export interface RescaleReport extends StructureReport {
  k: number;
}

const clamp = (v: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, v));

/**
 * R-13, one rule: walls (endpoints, thickness), opening offsets/widths, default thickness and placement x/y in
 * EVERY layout scale by k about the origin; heights, sills, elevations and W x D x H never scale; then thickness
 * clamp [2, 100], delete walls shorter than MIN_WALL_LENGTH_CM (with their openings, reported in droppedWallIds and
 * deletedOpeningIds) and refitOpenings. Throws DomainError('OUT_OF_WORLD') - and changes nothing - if any scaled
 * coordinate would leave +-WORLD_EXTENT_CM.
 *
 * Joined wall ends stay exactly equal (the same point scales to the same result); ends that a shrink brings within the
 * join tolerance of each other are welded, like in every other wall edit.
 */
export function rescaleDocument(doc: ProjectDoc, k: number): RescaleReport {
  if (!(Number.isFinite(k) && k > 0)) throw new DomainError('INVALID_ARGUMENT', 'the scale factor must be positive');
  const report: RescaleReport = { ...emptyReport(), k };
  if (k === 1) return report;

  const walls = Object.values(doc.walls);
  const placements = Object.values(doc.placements);
  const outside = (v: number) => !(Math.abs(v * k) <= WORLD_EXTENT_CM);
  if (
    walls.some((w) => [w.a.x, w.a.y, w.b.x, w.b.y].some(outside)) ||
    placements.some((p) => outside(p.xCm) || outside(p.yCm))
  ) {
    throw new DomainError('OUT_OF_WORLD', 'This scale would place the plan outside the supported area');
  }

  // Nothing below can fail any more: plan on plain copies, then write.
  const edit = beginEdit(doc);
  const thickness: Record<Id, number> = {};
  const clamped: Id[] = [];
  for (const w of walls) {
    setEnd(edit, { wallId: w.id, end: 'a' }, { x: w.a.x * k, y: w.a.y * k });
    setEnd(edit, { wallId: w.id, end: 'b' }, { x: w.b.x * k, y: w.b.y * k });
    const scaled = w.thicknessCm * k;
    thickness[w.id] = clamp(scaled, WALL_THICKNESS_RANGE);
    if (thickness[w.id] !== scaled) clamped.push(w.id);
  }
  weldTouched(edit);

  const dropped = new Set<Id>();
  for (const w of walls) {
    const after = edit.after[w.id] as Wall;
    if (Math.hypot(after.b.x - after.a.x, after.b.y - after.a.y) < MIN_WALL_LENGTH_CM) dropped.add(w.id);
  }
  for (const w of walls) {
    if (dropped.has(w.id)) {
      delete doc.walls[w.id];
      continue;
    }
    const after = edit.after[w.id] as Wall;
    const target = doc.walls[w.id] as Wall;
    target.a = { x: after.a.x, y: after.a.y };
    target.b = { x: after.b.x, y: after.b.y };
    target.thicknessCm = thickness[w.id] as number;
  }
  report.droppedWallIds = [...dropped].sort();
  report.clampedWallIds = clamped.filter((id) => !dropped.has(id)).sort();

  for (const o of Object.values(doc.openings)) {
    if (dropped.has(o.wallId)) {
      delete doc.openings[o.id];
      report.deletedOpeningIds.push(o.id);
    } else {
      o.offsetCm *= k;
      o.widthCm *= k;
    }
  }
  for (const p of placements) {
    p.xCm *= k;
    p.yCm *= k;
  }
  doc.settings.defaultWallThicknessCm = clamp(doc.settings.defaultWallThicknessCm * k, WALL_THICKNESS_RANGE);

  const refit = refitOpenings(doc);
  report.shrunkOpeningIds = refit.shrunkOpeningIds;
  report.deletedOpeningIds.push(...refit.deletedOpeningIds);
  return report;
}

function requireValidCalibration(cal: Calibration): void {
  const coords = [cal.p1.x, cal.p1.y, cal.p2.x, cal.p2.y];
  if (!coords.every(Number.isFinite)) throw new DomainError('INVALID_ARGUMENT', 'the reference points are not finite');
  if (!(calibrationLinePx(cal) > 0)) throw new DomainError('INVALID_ARGUMENT', 'the reference line has no length');
  if (!(Number.isFinite(cal.lengthCm) && cal.lengthCm > 0)) {
    throw new DomainError('INVALID_ARGUMENT', 'the real length must be a positive number');
  }
  if (!Number.isFinite(cmPerPx(cal))) throw new DomainError('INVALID_ARGUMENT', 'the scale is not finite');
}

/** Op: sets calibration; if one existed, rescales with k = s_new / s_old and returns the report. */
export function setCalibration(doc: ProjectDoc, cal: Calibration): RescaleReport | null {
  requireValidCalibration(cal);
  const before = doc.calibration ? cmPerPx(doc.calibration) : null;
  const report =
    before !== null && Number.isFinite(before) && before > 0 ? rescaleDocument(doc, cmPerPx(cal) / before) : null;
  doc.calibration = {
    p1: { x: cal.p1.x, y: cal.p1.y },
    p2: { x: cal.p2.x, y: cal.p2.y },
    lengthCm: cal.lengthCm,
  };
  return report;
}
