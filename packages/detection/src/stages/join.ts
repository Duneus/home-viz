import type { Vec2 } from '@hvm/domain';
import { angleBetweenDeg, closestOnSegment, dist, intersectLines, len, sub, unit } from './geom';
import type { GapPx } from './merge';
import type { RawSegment } from './segments';

/** Keyed by segment id. */
export type JoinedEnds = Map<number, { a: boolean; b: boolean }>;

/** Segments shorter than this that are not joined at both ends are dropped (§4.3 9). */
export const PRUNE_LENGTH_CM = 30;
export const JOIN_RADIUS_MIN_CM = 15;
/** Lines closer than this are treated as collinear: no intersection is computed, the ends meet at their midpoint. */
const PARALLEL_DEG = 15;

interface End {
  seg: number; // index into the working array
  which: 'a' | 'b';
}

const pointOf = (s: RawSegment, w: 'a' | 'b'): Vec2 => (w === 'a' ? s.a : s.b);

/** Least-squares point closest to all the given lines (point + direction). Null when ill-conditioned. */
function leastSquaresPoint(lines: Array<{ p: Vec2; d: Vec2 }>): Vec2 | null {
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;
  for (const { p, d } of lines) {
    const m11 = 1 - d.x * d.x;
    const m12 = -d.x * d.y;
    const m22 = 1 - d.y * d.y;
    a11 += m11;
    a12 += m12;
    a22 += m22;
    b1 += m11 * p.x + m12 * p.y;
    b2 += m12 * p.x + m22 * p.y;
  }
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-6) return null;
  return { x: (a22 * b1 - a12 * b2) / det, y: (a11 * b2 - a12 * b1) / det };
}

/**
 * §4.3 8-9. Endpoints of different segments within R = max(T, 15 cm) of each other form a node: all of them move to
 * the exact intersection of their centre-lines (least squares for 3 or more; the midpoint for near-collinear
 * pairs). A remaining endpoint within R of another segment's centre-line is extended or trimmed along its own
 * direction to that centre-line (tee, exact). Then segments shorter than 30 cm that are not joined at both ends
 * are pruned (with their gaps), and the joined flags are recomputed from the survivors.
 */
export function joinCorners(
  segs: RawSegment[],
  gaps: GapPx[],
  o: { T: number; cmPerWorkPx: number },
): { segments: RawSegment[]; gaps: GapPx[]; joinedEnds: JoinedEnds } {
  const R = Math.max(o.T, JOIN_RADIUS_MIN_CM / o.cmPerWorkPx);
  const work = segs.map((s) => ({ ...s, a: { ...s.a }, b: { ...s.b } }));
  const ends: End[] = [];
  work.forEach((_, i) => {
    ends.push({ seg: i, which: 'a' }, { seg: i, which: 'b' });
  });

  // 1. clusters of endpoints of different segments
  const parent = ends.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    return r;
  };
  for (let i = 0; i < ends.length; i++) {
    const ei = ends[i] as End;
    const pi = pointOf(work[ei.seg] as RawSegment, ei.which);
    for (let j = i + 1; j < ends.length; j++) {
      const ej = ends[j] as End;
      if (ej.seg === ei.seg) continue;
      if (dist(pi, pointOf(work[ej.seg] as RawSegment, ej.which)) <= R) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map<number, number[]>();
  ends.forEach((_, i) => {
    const r = find(i);
    const c = clusters.get(r);
    if (c) c.push(i);
    else clusters.set(r, [i]);
  });
  const clusterOf = new Map<number, number>(); // end index -> cluster key (only multi-segment clusters)
  for (const [key, members] of clusters) {
    if (new Set(members.map((m) => (ends[m] as End).seg)).size < 2) continue;
    const pts = members.map((m) => pointOf(work[(ends[m] as End).seg] as RawSegment, (ends[m] as End).which));
    const centroid = {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
    const lines = members.map((m) => {
      const s = work[(ends[m] as End).seg] as RawSegment;
      return { p: pointOf(s, (ends[m] as End).which), d: unit(sub(s.b, s.a)) };
    });
    let node: Vec2 = centroid;
    const nearParallel = lines.some((l, i) => lines.some((m, j) => j > i && angleBetweenDeg(l.d, m.d) < PARALLEL_DEG));
    if (!nearParallel || lines.length > 2) {
      const ls = leastSquaresPoint(lines);
      if (ls && dist(ls, centroid) <= 2 * R) node = ls;
    }
    for (const m of members) {
      const e = ends[m] as End;
      const s = work[e.seg] as RawSegment;
      if (e.which === 'a') s.a = { ...node };
      else s.b = { ...node };
      clusterOf.set(m, key);
    }
  }

  // 2. tees for the remaining endpoints
  const teeHost = new Map<number, number>(); // end index -> host segment index
  ends.forEach((e, ei) => {
    if (clusterOf.has(ei)) return;
    const s = work[e.seg] as RawSegment;
    const p = pointOf(s, e.which);
    const d = unit(sub(s.b, s.a));
    let best: { host: number; x: Vec2; gap: number } | null = null;
    work.forEach((host, hi) => {
      if (hi === e.seg) return;
      if (closestOnSegment(p, host.a, host.b).dist > R) return;
      const hd = unit(sub(host.b, host.a));
      if (angleBetweenDeg(d, hd) < PARALLEL_DEG) return;
      const hit = intersectLines(p, d, host.a, sub(host.b, host.a));
      if (!hit || hit.u < 0 || hit.u > 1) return;
      const gap = dist(p, hit.point);
      if (gap <= 2 * R && (!best || gap < best.gap)) best = { host: hi, x: hit.point, gap };
    });
    if (best) {
      const { x, host } = best as { host: number; x: Vec2; gap: number };
      if (e.which === 'a') s.a = { ...x };
      else s.b = { ...x };
      teeHost.set(ei, host);
    }
  });

  // 3. prune, recomputing joins from the survivors until stable
  const minLen = PRUNE_LENGTH_CM / o.cmPerWorkPx;
  const alive = work.map((s) => len(sub(s.b, s.a)) > 1e-6);
  const endJoined = (ei: number): boolean => {
    const key = clusterOf.get(ei);
    if (key !== undefined) {
      const segsInCluster = new Set(
        (clusters.get(key) as number[]).map((m) => (ends[m] as End).seg).filter((s) => alive[s]),
      );
      return segsInCluster.size >= 2;
    }
    const host = teeHost.get(ei);
    return host !== undefined && (alive[host] as boolean);
  };
  for (let changed = true; changed; ) {
    changed = false;
    work.forEach((s, i) => {
      if (!alive[i]) return;
      if (len(sub(s.b, s.a)) < minLen && !(endJoined(2 * i) && endJoined(2 * i + 1))) {
        alive[i] = false;
        changed = true;
      }
    });
  }

  const segments: RawSegment[] = [];
  const joinedEnds: JoinedEnds = new Map();
  work.forEach((s, i) => {
    if (!alive[i]) return;
    segments.push(s);
    joinedEnds.set(s.id, { a: endJoined(2 * i), b: endJoined(2 * i + 1) });
  });
  const ids = new Set(segments.map((s) => s.id));
  return { segments, gaps: gaps.filter((g) => ids.has(g.segId)), joinedEnds };
}
