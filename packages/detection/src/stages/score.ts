import type { Vec2 } from '@hvm/domain';
import type { DetectionResult, DetectionSuggestion, Mask } from '../types';
import { closestOnSegment, dist, len, sub, unit } from './geom';
import type { JoinedEnds } from './join';
import type { RawSegment } from './segments';

export const GOOD_COVERAGE = 0.7;
export const FAILED_COVERAGE = 0.4;
export const MIN_CYCLE_AREA_M2 = 10;
export const DENSITY_RANGE: readonly [number, number] = [0.2, 3];
/** Share of the mask taken away by the top-hat above which "pick the wall colour" is suggested (R-19). */
export const OVER_THICK_SUGGEST = 0.1;
const CV_FREE = 0.35;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Confidence = mask support x thickness consistency (CV > 0.35 lowers it) x length factor (< 3 T penalized). */
export function segmentConfidence(s: RawSegment): number {
  const consistency = s.thicknessCv <= CV_FREE ? 1 : Math.max(0.2, 1 - (s.thicknessCv - CV_FREE) * 1.5);
  const lengthFactor = Math.min(1, len(sub(s.b, s.a)) / (3 * Math.max(s.thicknessPx, 1)));
  return clamp01(s.support * consistency * lengthFactor);
}

/** Share of wall-mask pixels that lie inside some segment rectangle (thickness x 1.2 + 1 px wide, 1 px longer). */
export function maskCoverage(segments: RawSegment[], wallMask: Mask): number {
  const { width: w, height: h, data } = wallMask;
  let total = 0;
  for (let i = 0; i < data.length; i++) total += data[i] as number;
  if (total === 0) return 0;
  const covered = new Uint8Array(w * h);
  for (const s of segments) {
    const l = dist(s.a, s.b);
    const d = unit(sub(s.b, s.a));
    const halfW = (s.thicknessPx * 1.2 + 1) / 2;
    const halfL = l / 2 + 0.5;
    const c = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const ex = Math.abs(d.x) * halfL + Math.abs(d.y) * halfW;
    const ey = Math.abs(d.y) * halfL + Math.abs(d.x) * halfW;
    const x0 = Math.max(0, Math.floor(c.x - ex));
    const x1 = Math.min(w - 1, Math.ceil(c.x + ex));
    const y0 = Math.max(0, Math.floor(c.y - ey));
    const y1 = Math.min(h - 1, Math.ceil(c.y + ey));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - c.x;
        const py = y + 0.5 - c.y;
        if (Math.abs(px * d.x + py * d.y) <= halfL && Math.abs(-px * d.y + py * d.x) <= halfW) covered[y * w + x] = 1;
      }
    }
  }
  let hit = 0;
  for (let i = 0; i < data.length; i++) hit += data[i] === 1 && covered[i] === 1 ? 1 : 0;
  return hit / total;
}

/** Area (px^2) of the largest bounded face of the planar graph formed by the segments (tees split their host). */
export function largestCycleAreaPx(segments: RawSegment[]): number {
  const key = (p: Vec2): string => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
  const verts = new Map<string, number>();
  const pos: Vec2[] = [];
  const vid = (p: Vec2): number => {
    const k = key(p);
    let id = verts.get(k);
    if (id === undefined) {
      id = pos.length;
      verts.set(k, id);
      pos.push(p);
    }
    return id;
  };
  for (const s of segments) {
    vid(s.a);
    vid(s.b);
  }
  const adj: Array<Set<number>> = pos.map(() => new Set<number>());
  const EPS = 0.05;
  for (const s of segments) {
    const ids = new Set<number>([vid(s.a), vid(s.b)]);
    for (let v = 0; v < pos.length; v++) {
      const p = pos[v] as Vec2;
      if (p.x < Math.min(s.a.x, s.b.x) - EPS || p.x > Math.max(s.a.x, s.b.x) + EPS) continue;
      if (p.y < Math.min(s.a.y, s.b.y) - EPS || p.y > Math.max(s.a.y, s.b.y) + EPS) continue;
      if (closestOnSegment(p, s.a, s.b).dist <= EPS) ids.add(v);
    }
    const ordered = [...ids].sort(
      (x, y) => closestOnSegment(pos[x] as Vec2, s.a, s.b).t - closestOnSegment(pos[y] as Vec2, s.a, s.b).t,
    );
    for (let i = 0; i + 1 < ordered.length; i++) {
      const u = ordered[i] as number;
      const v = ordered[i + 1] as number;
      if (u !== v) {
        (adj[u] as Set<number>).add(v);
        (adj[v] as Set<number>).add(u);
      }
    }
  }
  // neighbours sorted by angle; face walk: arriving at v from u, leave along the neighbour that precedes u
  const sorted = adj.map((set, v) => {
    const p = pos[v] as Vec2;
    return [...set].sort(
      (a, b) =>
        Math.atan2((pos[a] as Vec2).y - p.y, (pos[a] as Vec2).x - p.x) -
        Math.atan2((pos[b] as Vec2).y - p.y, (pos[b] as Vec2).x - p.x),
    );
  });
  const used = new Set<string>();
  let best = 0;
  for (let u0 = 0; u0 < pos.length; u0++) {
    for (const v0 of sorted[u0] as number[]) {
      if (used.has(`${u0}>${v0}`)) continue;
      let area = 0;
      let u = u0;
      let v = v0;
      for (let guard = 0; guard < 100000 && !used.has(`${u}>${v}`); guard++) {
        used.add(`${u}>${v}`);
        const pu = pos[u] as Vec2;
        const pv = pos[v] as Vec2;
        area += pu.x * pv.y - pv.x * pu.y;
        const ring = sorted[v] as number[];
        const i = ring.indexOf(u);
        const next = ring[(i - 1 + ring.length) % ring.length] as number;
        u = v;
        v = next;
      }
      if (area / 2 > best) best = area / 2;
    }
  }
  return best;
}

export function scoreAndClassify(args: {
  segments: RawSegment[];
  joined: JoinedEnds;
  wallMask: Mask;
  cmPerWorkPx: number;
  overThickRemovedFraction: number;
}): Pick<DetectionResult, 'outcome' | 'failureReason' | 'suggestions' | 'stats'> & {
  confidence: Map<number, number>;
} {
  const { segments, wallMask, cmPerWorkPx, overThickRemovedFraction } = args;
  const confidence = new Map<number, number>();
  for (const s of segments) confidence.set(s.id, segmentConfidence(s));

  const coverage = segments.length > 0 ? maskCoverage(segments, wallMask) : 0;
  let totalLen = 0;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const s of segments) {
    totalLen += dist(s.a, s.b);
    for (const p of [s.a, s.b]) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  const cmToM = cmPerWorkPx / 100;
  const lengthM = totalLen * cmToM;
  const areaM2 =
    segments.length > 0 ? Math.max(1, (maxX - minX) * cmToM) * Math.max(1, (maxY - minY) * cmToM) : 0;
  const density = areaM2 > 0 ? lengthM / areaM2 : 0;
  const cycleM2 = segments.length > 0 ? largestCycleAreaPx(segments) * cmToM * cmToM : 0;

  // length-weighted median thickness
  const byThickness = segments
    .map((s) => ({ t: s.thicknessPx * cmPerWorkPx, l: dist(s.a, s.b) }))
    .sort((x, y) => x.t - y.t);
  let typical = 0;
  let acc = 0;
  for (const e of byThickness) {
    acc += e.l;
    if (acc >= totalLen / 2) {
      typical = e.t;
      break;
    }
  }

  const suggestions: DetectionSuggestion[] = [];
  const suggest = (...s: DetectionSuggestion[]): void => {
    for (const x of s) if (!suggestions.includes(x)) suggestions.push(x);
  };
  let outcome: DetectionResult['outcome'];
  let failureReason: DetectionResult['failureReason'] = null;
  if (segments.length === 0) {
    outcome = 'failed';
    failureReason = 'no-segments';
    suggest('pick-wall-colour', 'raise-sensitivity', 'shrink-region');
  } else if (coverage < FAILED_COVERAGE) {
    outcome = 'failed';
    failureReason = 'low-coverage';
    suggest('shrink-region', 'raise-sensitivity');
  } else if (density < DENSITY_RANGE[0] || density > DENSITY_RANGE[1]) {
    outcome = 'failed';
    failureReason = 'density';
    if (density > DENSITY_RANGE[1]) suggest('shrink-region', 'pick-wall-colour');
    else suggest('raise-sensitivity', 'shrink-region');
  } else if (coverage < GOOD_COVERAGE || cycleM2 < MIN_CYCLE_AREA_M2) {
    outcome = 'partial';
    if (cycleM2 < MIN_CYCLE_AREA_M2) suggest('outline-not-closed');
    if (coverage < GOOD_COVERAGE) suggest('raise-sensitivity');
  } else {
    outcome = 'good';
  }
  if (outcome !== 'good' && overThickRemovedFraction >= OVER_THICK_SUGGEST) suggest('pick-wall-colour');
  if (outcome === 'failed') suggest('draw-manually');

  return {
    outcome,
    failureReason,
    suggestions,
    stats: {
      coverage,
      densityMPerM2: density,
      largestCycleAreaM2: cycleM2,
      typicalThicknessCm: typical,
      dominantAngleDeg: 0, // filled in by the pipeline
      binarization: 'otsu', // filled in by the pipeline
      overThickRemovedFraction,
      droppedAsDuplicates: 0,
    },
    confidence,
  };
}
