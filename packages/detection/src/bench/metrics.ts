import type { OpeningType, Vec2 } from '@hvm/domain';
import { addv, dist, dot, length, mul, projectClamped, type Seg, sub, unit } from './geom';
import { cornersOf, junctionsOf, pointAt } from './topology';

/**
 * Normative bench metrics (A§9.4). Everything is in world cm; `offsetCm` is the distance from the wall's `a` to the
 * opening CENTRE (A§5).
 */
export interface TruthWall {
  a: Vec2;
  b: Vec2;
  thicknessCm: number;
}
export interface TruthOpening {
  wall: number;
  offsetCm: number;
  widthCm: number;
  type: OpeningType;
}
export interface MeasuredWall {
  tempId: string;
  a: Vec2;
  b: Vec2;
  thicknessCm: number;
}
export interface MeasuredOpening {
  wallTempId: string;
  offsetCm: number;
  widthCm: number;
}

/** Sampling step, match distance floor and angle limit (A§9.4 "Match rule"). */
export const SAMPLE_STEP_CM = 2;
export const MATCH_DIST_FLOOR_CM = 5;
export const MATCH_ANGLE_DEG = 10;
export const OPENING_IOU_MIN = 0.5;
const CORNER_JOIN_RADIUS_FLOOR_CM = 15;

export interface PlanMetrics {
  /** matched GT sample length / GT length */
  recall: number;
  /** unmatched detected sample length / detected length */
  falsePositive: number;
  /** share of matched GT length whose thickness is within max(3 cm, 0.3 t) */
  thicknessOk: number;
  cornersJoined: number;
  cornersTotal: number;
  openingsHit: number;
  openingsTotal: number;
  /** raw lengths (cm) the rates above are made of; the aggregate sums these */
  gtLengthCm: number;
  detectedLengthCm: number;
  matchedLengthCm: number;
  falsePositiveLengthCm: number;
  thicknessOkLengthCm: number;
}

export interface Sample {
  p: Vec2;
  /** cm from the wall's `a` */
  t: number;
  /** length share in cm */
  w: number;
}

/**
 * Samples a centre-line every `step` cm, both ends included. Each sample carries the length of its Voronoi cell, so
 * interior samples carry `step` and end samples their actual share; the weights add up to the wall length.
 */
export function sampleSegment(s: Seg, step: number = SAMPLE_STEP_CM): Sample[] {
  const l = length(s);
  const ts: number[] = [];
  for (let t = 0; t < l - 1e-9; t += step) ts.push(t);
  ts.push(l);
  return ts.map((t, i) => {
    const lo = i === 0 ? 0 : ((ts[i - 1] as number) + t) / 2;
    const hi = i === ts.length - 1 ? l : (t + (ts[i + 1] as number)) / 2;
    return { p: pointAt(s, t), t, w: hi - lo };
  });
}

const matchTol = (t: number): number => Math.max(MATCH_DIST_FLOOR_CM, t / 2);

/** A segment with its direction and bounding box precomputed, so per-sample matching stays cheap. */
interface Prepared {
  seg: Seg;
  ux: number;
  uy: number;
  len: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
function prepare(s: Seg): Prepared {
  const u = unit(s);
  return {
    seg: s,
    ux: u.x,
    uy: u.y,
    len: length(s),
    minX: Math.min(s.a.x, s.b.x),
    maxX: Math.max(s.a.x, s.b.x),
    minY: Math.min(s.a.y, s.b.y),
    maxY: Math.max(s.a.y, s.b.y),
  };
}
const COS_LIMIT = Math.cos((MATCH_ANGLE_DEG * Math.PI) / 180);

/** Distance from p to the prepared segment, or +Infinity when it is farther than `tol` or the angle exceeds the limit. */
function compatibleDistance(p: Vec2, ref: Prepared, o: Prepared, tol: number): number {
  if (p.x < o.minX - tol || p.x > o.maxX + tol || p.y < o.minY - tol || p.y > o.maxY + tol)
    return Number.POSITIVE_INFINITY;
  if (Math.abs(ref.ux * o.ux + ref.uy * o.uy) < COS_LIMIT) return Number.POSITIVE_INFINITY;
  const t = Math.min(o.len, Math.max(0, (p.x - o.seg.a.x) * o.ux + (p.y - o.seg.a.y) * o.uy));
  const d = Math.hypot(p.x - (o.seg.a.x + o.ux * t), p.y - (o.seg.a.y + o.uy * t));
  return d <= tol ? d : Number.POSITIVE_INFINITY;
}

/** Index of the nearest compatible `others` segment (within `tol`, angle <= 10 deg) of `p`, or -1. */
function nearestMatch(p: Vec2, ref: Prepared, others: readonly Prepared[], tol: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < others.length; i++) {
    const d = compatibleDistance(p, ref, others[i] as Prepared, tol);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

function rate(num: number, den: number, whenEmpty: number): number {
  return den > 0 ? num / den : whenEmpty;
}

export function computeMetrics(
  truth: { walls: readonly TruthWall[]; openings: readonly TruthOpening[] },
  detected: { walls: readonly MeasuredWall[]; openings: readonly MeasuredOpening[] },
): PlanMetrics {
  const gt = truth.walls;
  const det = detected.walls;
  const gtP = gt.map(prepare);
  const detP = det.map(prepare);

  // Recall and thickness: match every GT sample to the nearest compatible detected wall.
  const gtSamples = gt.map((g) => sampleSegment(g));
  const matchedDet: number[][] = gtSamples.map((samples, gi) =>
    samples.map((s) => nearestMatch(s.p, gtP[gi] as Prepared, detP, matchTol((gt[gi] as TruthWall).thicknessCm))),
  );
  let gtLen = 0;
  let matchedLen = 0;
  let thickOkLen = 0;
  gtSamples.forEach((samples, gi) => {
    const g = gt[gi] as TruthWall;
    samples.forEach((s, si) => {
      gtLen += s.w;
      const di = matchedDet[gi]?.[si] ?? -1;
      if (di < 0) return;
      matchedLen += s.w;
      const d = det[di] as MeasuredWall;
      if (Math.abs(d.thicknessCm - g.thicknessCm) <= Math.max(3, 0.3 * g.thicknessCm)) thickOkLen += s.w;
    });
  });

  // False positives: detected samples that no GT wall explains under the same rule.
  let detLen = 0;
  let fpLen = 0;
  det.forEach((d, di) => {
    for (const s of sampleSegment(d)) {
      detLen += s.w;
      const explained = gtP.some(
        (g, gi) =>
          compatibleDistance(s.p, detP[di] as Prepared, g, matchTol((gt[gi] as TruthWall).thicknessCm)) <
          Number.POSITIVE_INFINITY,
      );
      if (!explained) fpLen += s.w;
    }
  });

  // Corners.
  const detJunctions = junctionsOf(det);
  let cornersTotal = 0;
  let cornersJoined = 0;
  for (const j of junctionsOf(gt)) {
    for (const [armA, armB] of cornersOf(j)) {
      cornersTotal++;
      const match = (wall: number): number => {
        const g = gt[wall] as TruthWall;
        const t = projectClamped(g, j.point);
        const samples = gtSamples[wall] as Sample[];
        let bi = 0;
        samples.forEach((s, i) => {
          if (Math.abs(s.t - t) < Math.abs((samples[bi] as Sample).t - t)) bi = i;
        });
        return matchedDet[wall]?.[bi] ?? -1;
      };
      const d1 = match(armA.wall);
      const d2 = match(armB.wall);
      if (d1 < 0 || d2 < 0 || d1 === d2) continue;
      const radius = Math.max(
        CORNER_JOIN_RADIUS_FLOOR_CM,
        (gt[armA.wall] as TruthWall).thicknessCm,
        (gt[armB.wall] as TruthWall).thicknessCm,
      );
      if (
        detJunctions.some((dj) => dist(dj.point, j.point) <= radius && dj.walls.includes(d1) && dj.walls.includes(d2))
      )
        cornersJoined++;
    }
  }

  // Opening recall (reported only).
  const detById = new Map(det.map((d, i) => [d.tempId, i]));
  let openingsHit = 0;
  for (const o of truth.openings) {
    const g = gt[o.wall];
    if (!g) continue;
    const samples = gtSamples[o.wall] as Sample[];
    let bi = 0;
    samples.forEach((s, i) => {
      if (Math.abs(s.t - o.offsetCm) < Math.abs((samples[bi] as Sample).t - o.offsetCm)) bi = i;
    });
    const di = matchedDet[o.wall]?.[bi] ?? -1;
    if (di < 0) continue;
    const gu = unit(g);
    const gtLo = o.offsetCm - o.widthCm / 2;
    const gtHi = o.offsetCm + o.widthCm / 2;
    const hit = detected.openings.some((so) => {
      if (detById.get(so.wallTempId) !== di) return false;
      const d = det[di] as MeasuredWall;
      const du = unit(d);
      const toG = (off: number): number => dot(sub(addv(d.a, mul(du, off)), g.a), gu);
      const p0 = toG(so.offsetCm - so.widthCm / 2);
      const p1 = toG(so.offsetCm + so.widthCm / 2);
      return intervalIoU(gtLo, gtHi, Math.min(p0, p1), Math.max(p0, p1)) >= OPENING_IOU_MIN;
    });
    if (hit) openingsHit++;
  }

  return {
    recall: rate(matchedLen, gtLen, 1),
    falsePositive: rate(fpLen, detLen, 0),
    thicknessOk: rate(thickOkLen, matchedLen, 0),
    cornersJoined,
    cornersTotal,
    openingsHit,
    openingsTotal: truth.openings.length,
    gtLengthCm: gtLen,
    detectedLengthCm: detLen,
    matchedLengthCm: matchedLen,
    falsePositiveLengthCm: fpLen,
    thicknessOkLengthCm: thickOkLen,
  };
}

export function intervalIoU(a0: number, a1: number, b0: number, b1: number): number {
  const inter = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const union = a1 - a0 + (b1 - b0) - inter;
  return union > 0 ? inter / union : 0;
}

/** Share of GT corners joined; 1 when the plan has none. */
export const cornerRate = (m: Pick<PlanMetrics, 'cornersJoined' | 'cornersTotal'>): number =>
  rate(m.cornersJoined, m.cornersTotal, 1);
/** Opening recall; null when the plan has no openings. */
export const openingRecall = (m: Pick<PlanMetrics, 'openingsHit' | 'openingsTotal'>): number | null =>
  m.openingsTotal > 0 ? m.openingsHit / m.openingsTotal : null;

/** Micro-average: length-weighted rates, count-weighted corners (A§9.4 "Aggregate"). */
export function aggregateMetrics(list: readonly PlanMetrics[]): PlanMetrics {
  const sum = (f: (m: PlanMetrics) => number): number => list.reduce((acc, m) => acc + f(m), 0);
  const gtLengthCm = sum((m) => m.gtLengthCm);
  const detectedLengthCm = sum((m) => m.detectedLengthCm);
  const matchedLengthCm = sum((m) => m.matchedLengthCm);
  const falsePositiveLengthCm = sum((m) => m.falsePositiveLengthCm);
  const thicknessOkLengthCm = sum((m) => m.thicknessOkLengthCm);
  return {
    recall: rate(matchedLengthCm, gtLengthCm, 1),
    falsePositive: rate(falsePositiveLengthCm, detectedLengthCm, 0),
    thicknessOk: rate(thicknessOkLengthCm, matchedLengthCm, 0),
    cornersJoined: sum((m) => m.cornersJoined),
    cornersTotal: sum((m) => m.cornersTotal),
    openingsHit: sum((m) => m.openingsHit),
    openingsTotal: sum((m) => m.openingsTotal),
    gtLengthCm,
    detectedLengthCm,
    matchedLengthCm,
    falsePositiveLengthCm,
    thicknessOkLengthCm,
  };
}
