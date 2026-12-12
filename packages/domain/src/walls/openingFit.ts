import type { Id, Opening, ProjectDoc, Vec2, Wall } from '../model/types';
import { MIN_OPENING_GAP_CM, MIN_OPENING_WIDTH_CM } from './constants';
import type { WallGeometry } from './geometry';
import { type ClearSpan, clearSpanOf } from './query';

/** Interval tolerance: results this close to the input are returned unchanged (keeps refit idempotent). */
const SAME_EPS = 1e-6;

/**
 * Clamp one opening into its wall's clear span keeping >= MIN_OPENING_GAP_CM to neighbours; null if no room.
 * The opening shrinks (it never slides): the result is its interval intersected with the best free interval
 * (largest overlap). Null when nothing is left, or when the result would be narrower than MIN_OPENING_WIDTH_CM
 * while having been shrunk (R-25).
 */
export function fitOpening(
  o: Opening,
  span: ClearSpan,
  others: readonly Opening[],
): { offsetCm: number; widthCm: number } | null {
  if (!(o.widthCm > 0) || !Number.isFinite(o.offsetCm) || !Number.isFinite(o.widthCm)) return null;
  const lo = o.offsetCm - o.widthCm / 2;
  const hi = o.offsetCm + o.widthCm / 2;

  // Free intervals: the clear span minus every neighbour widened by the gap.
  const forbidden = others
    .filter((p) => p.id !== o.id && Number.isFinite(p.offsetCm) && p.widthCm > 0)
    .map(
      (p) =>
        [p.offsetCm - p.widthCm / 2 - MIN_OPENING_GAP_CM, p.offsetCm + p.widthCm / 2 + MIN_OPENING_GAP_CM] as const,
    )
    .sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let cursor = span.startCm;
  for (const [f0, f1] of forbidden) {
    if (f0 > cursor) free.push([cursor, Math.min(f0, span.endCm)]);
    cursor = Math.max(cursor, f1);
  }
  if (cursor < span.endCm) free.push([cursor, span.endCm]);

  let best: { s0: number; s1: number } | null = null;
  for (const [f0, f1] of free) {
    const s0 = Math.max(lo, f0);
    const s1 = Math.min(hi, f1);
    if (s1 - s0 > 0 && (!best || s1 - s0 > best.s1 - best.s0 + SAME_EPS)) best = { s0, s1 };
  }
  if (!best) return null;
  if (Math.abs(best.s0 - lo) <= SAME_EPS && Math.abs(best.s1 - hi) <= SAME_EPS) {
    return { offsetCm: o.offsetCm, widthCm: o.widthCm };
  }
  const widthCm = best.s1 - best.s0;
  if (widthCm < Math.min(MIN_OPENING_WIDTH_CM, o.widthCm)) return null;
  return { offsetCm: (best.s0 + best.s1) / 2, widthCm };
}

/**
 * R-25 on a draft: shrink openings that no longer fit; delete those that would be < MIN_OPENING_WIDTH_CM.
 * Per wall the openings are processed in offset order; each one is fitted against the already-fitted earlier ones,
 * so the result is stable (a second run changes nothing).
 */
export function refitOpenings(doc: ProjectDoc, wallIds?: Id[]): { shrunkOpeningIds: Id[]; deletedOpeningIds: Id[] } {
  const byWall = new Map<Id, Opening[]>();
  const wanted = wallIds ? new Set(wallIds) : null;
  for (const o of Object.values(doc.openings)) {
    if (wanted && !wanted.has(o.wallId)) continue;
    const list = byWall.get(o.wallId);
    if (list) list.push(o);
    else byWall.set(o.wallId, [o]);
  }
  const shrunk: Id[] = [];
  const deleted: Id[] = [];
  for (const wallId of [...byWall.keys()].sort()) {
    const list = (byWall.get(wallId) as Opening[]).sort((a, b) => a.offsetCm - b.offsetCm || (a.id < b.id ? -1 : 1));
    if (!doc.walls[wallId]) continue;
    const span = clearSpanOf(doc.walls, wallId);
    const kept: Opening[] = [];
    for (const o of list) {
      const fit = fitOpening(o, span, kept);
      if (!fit) {
        deleted.push(o.id);
        delete doc.openings[o.id];
        continue;
      }
      if (fit.offsetCm !== o.offsetCm || fit.widthCm !== o.widthCm) {
        shrunk.push(o.id);
        o.offsetCm = fit.offsetCm;
        o.widthCm = fit.widthCm;
      }
      kept.push(o);
    }
  }
  return { shrunkOpeningIds: shrunk, deletedOpeningIds: deleted };
}

/** Point at `sCm` along the centre-line (offset to a face for 'left'/'right'; default 'centre'). */
export function pointOnWall(wall: Wall, sCm: number, side: 'left' | 'right' | 'centre' = 'centre'): Vec2 {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return { x: wall.a.x, y: wall.a.y };
  const dirX = dx / length;
  const dirY = dy / length;
  const off = side === 'centre' ? 0 : (side === 'left' ? 1 : -1) * (wall.thicknessCm / 2);
  return { x: wall.a.x + dirX * sCm + dirY * off, y: wall.a.y + dirY * sCm - dirX * off };
}

export interface DoorSwing {
  openingId: Id;
  hinge: Vec2; // on the swing-side face at the hinge end of the opening
  radiusCm: number; // = opening width
  closedDir: Vec2; // along the wall, from hinge toward the other jamb
  openDir: Vec2; // perpendicular, toward the swing side
  sector: Vec2[]; // quarter-disc polygon: hinge, then 16 arc points from the closed to the open position
}

const ARC_POINTS = 16;

/** Swing geometry of a door (§2.1c). Uses the clamped cut of `geo` when present, else the raw opening interval. */
export function doorSwing(geo: WallGeometry, wall: Wall, opening: Opening): DoorSwing {
  const cut = geo.solids[opening.wallId]?.cuts.find((c) => c.openingId === opening.id);
  const s0 = cut ? cut.s0Cm : opening.offsetCm - opening.widthCm / 2;
  const s1 = cut ? cut.s1Cm : opening.offsetCm + opening.widthCm / 2;
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy) || 1;
  const d = { x: dx / length, y: dy / length };
  const left = { x: d.y, y: -d.x };
  const closedDir = opening.hinge === 'start' ? d : { x: -d.x, y: -d.y };
  const openDir = opening.swing === 'left' ? left : { x: -left.x, y: -left.y };
  const hingeS = opening.hinge === 'start' ? s0 : s1;
  const hinge = pointOnWall(wall, hingeS, opening.swing);
  const radiusCm = s1 - s0;
  const sector: Vec2[] = [hinge];
  for (let k = 0; k < ARC_POINTS; k++) {
    const t = (k / (ARC_POINTS - 1)) * (Math.PI / 2);
    const c = Math.cos(t);
    const s = Math.sin(t);
    sector.push({
      x: hinge.x + radiusCm * (closedDir.x * c + openDir.x * s),
      y: hinge.y + radiusCm * (closedDir.y * c + openDir.y * s),
    });
  }
  return { openingId: opening.id, hinge, radiusCm, closedDir, openDir, sector };
}
