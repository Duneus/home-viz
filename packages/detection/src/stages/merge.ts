import type { Vec2 } from '@hvm/domain';
import type { GrayImage } from '../types';
import { angleBetweenDeg, dist, dot, len, sub, unit } from './geom';
import type { RawSegment } from './segments';

/** Bridged gap (§4.3 7), stored as ABSOLUTE work-px endpoints so trimming a segment's ends cannot shift it. */
export interface GapPx {
  segId: number;
  p0: Vec2;
  p1: Vec2;
  guessedType: 'door' | 'window';
}

export const COLLINEAR_DEG = 3;
export const BRIDGE_MIN_CM = 50;
export const BRIDGE_MAX_CM = 250;
const SILENT_GAP_T = 1.5;
const OFFSET_T = 0.5;

const similarThickness = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(0.3 * Math.max(a, b), 1.5);

/** Perpendicular distance from p to the infinite line through s. */
const lineDist = (p: Vec2, s: RawSegment): number => {
  const d = unit(sub(s.b, s.a));
  const v = sub(p, s.a);
  return Math.abs(v.x * d.y - v.y * d.x);
};

function collinear(s: RawSegment, t: RawSegment, T: number): boolean {
  const ds = sub(s.b, s.a);
  const dt = sub(t.b, t.a);
  if (angleBetweenDeg(ds, dt) >= COLLINEAR_DEG) return false;
  const base = len(ds) >= len(dt) ? s : t;
  const other = base === s ? t : s;
  return lineDist(other.a, base) < OFFSET_T * T && lineDist(other.b, base) < OFFSET_T * T;
}

/**
 * Window evidence (R-21 Should): at least two thin dark lines running along the gap, seen at three of five
 * positions across the middle of the gap. A door leaf or swing arc crosses such a profile at most once.
 */
export function guessGapType(p0: Vec2, p1: Vec2, T: number, gray: GrayImage): 'door' | 'window' {
  const d = unit(sub(p1, p0));
  const n = { x: -d.y, y: d.x };
  const l = dist(p0, p1);
  const half = Math.max(2, Math.round(0.8 * T));
  let hits = 0;
  for (let k = 0; k < 5; k++) {
    const c = { x: p0.x + d.x * l * (0.2 + 0.15 * k), y: p0.y + d.y * l * (0.2 + 0.15 * k) };
    let runs = 0;
    let inDark = false;
    for (let o = -half; o <= half; o++) {
      const x = Math.floor(c.x + n.x * o);
      const y = Math.floor(c.y + n.y * o);
      const dark =
        x >= 0 && y >= 0 && x < gray.width && y < gray.height && (gray.data[y * gray.width + x] as number) < 128;
      if (dark && !inDark) runs++;
      inDark = dark;
    }
    if (runs >= 2) hits++;
  }
  return hits >= 3 ? 'window' : 'door';
}

/**
 * §4.3 7. Collinear segments (angle < 3 degrees, lateral offset < 0.5 T) are chained along their line: a gap below
 * 1.5 T (or an overlap) fuses silently; a gap of 50-250 cm between segments of similar thickness fuses too and is
 * reported as a suggested opening. Fused segments get new ids; unfused ones keep theirs.
 */
export function mergeAndBridge(
  segs: RawSegment[],
  o: { T: number; cmPerWorkPx: number; gray: GrayImage },
): { segments: RawSegment[]; gaps: GapPx[] } {
  const n = segs.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    for (let c = i; parent[c] !== r; ) {
      const nx = parent[c] as number;
      parent[c] = r;
      c = nx;
    }
    return r;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (collinear(segs[i] as RawSegment, segs[j] as RawSegment, o.T)) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, RawSegment[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(segs[i] as RawSegment);
    else groups.set(r, [segs[i] as RawSegment]);
  }

  const bridgeMin = BRIDGE_MIN_CM / o.cmPerWorkPx;
  const bridgeMax = BRIDGE_MAX_CM / o.cmPerWorkPx;
  let nextId = segs.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  const segments: RawSegment[] = [];
  const gaps: GapPx[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      segments.push(group[0] as RawSegment);
      continue;
    }
    const longest = group.reduce((m, s) => (len(sub(s.b, s.a)) > len(sub(m.b, m.a)) ? s : m));
    const dir = unit(sub(longest.b, longest.a));
    const proj = (p: Vec2): number => dot(p, dir);
    // orient every member along dir, then sort by start
    const oriented = group
      .map((s) => (proj(s.a) <= proj(s.b) ? { s, a: s.a, b: s.b } : { s, a: s.b, b: s.a }))
      .sort((x, y) => proj(x.a) - proj(y.a));

    let run: typeof oriented = [oriented[0] as (typeof oriented)[number]];
    const runGaps: Array<{ p0: Vec2; p1: Vec2 }> = [];
    const flush = (): void => {
      if (run.length === 1) {
        segments.push((run[0] as (typeof oriented)[number]).s);
        return;
      }
      let wsum = 0;
      let cx = 0;
      let cy = 0;
      let th = 0;
      let sup = 0;
      let cv = 0;
      for (const m of run) {
        const l = dist(m.a, m.b);
        wsum += l;
        cx += ((m.a.x + m.b.x) / 2) * l;
        cy += ((m.a.y + m.b.y) / 2) * l;
        th += m.s.thicknessPx * l;
        sup += m.s.support * l;
        cv = Math.max(cv, m.s.thicknessCv);
      }
      const c = { x: cx / wsum, y: cy / wsum };
      const n2 = { x: -dir.y, y: dir.x };
      const onLine = (p: Vec2): Vec2 => {
        const e = (p.x - c.x) * n2.x + (p.y - c.y) * n2.y;
        return { x: p.x - n2.x * e, y: p.y - n2.y * e };
      };
      let first = (run[0] as (typeof oriented)[number]).a;
      let last = (run[0] as (typeof oriented)[number]).b;
      for (const m of run) {
        if (proj(m.a) < proj(first)) first = m.a;
        if (proj(m.b) > proj(last)) last = m.b;
      }
      const id = nextId++;
      segments.push({
        id,
        a: onLine(first),
        b: onLine(last),
        thicknessPx: th / wsum,
        thicknessCv: cv,
        support: sup / wsum,
      });
      for (const g of runGaps) {
        const p0 = onLine(g.p0);
        const p1 = onLine(g.p1);
        gaps.push({ segId: id, p0, p1, guessedType: guessGapType(p0, p1, o.T, o.gray) });
      }
    };

    let reach = proj((run[0] as (typeof oriented)[number]).b);
    let reachPoint = (run[0] as (typeof oriented)[number]).b;
    for (let k = 1; k < oriented.length; k++) {
      const next = oriented[k] as (typeof oriented)[number];
      const gap = proj(next.a) - reach;
      const runThickness = run.reduce((s, m) => s + m.s.thicknessPx, 0) / run.length;
      const similar = similarThickness(runThickness, next.s.thicknessPx);
      if (gap < SILENT_GAP_T * o.T && similar) {
        run.push(next);
      } else if (gap >= bridgeMin && gap <= bridgeMax && similar) {
        runGaps.push({ p0: reachPoint, p1: next.a });
        run.push(next);
      } else {
        flush();
        run = [next];
        runGaps.length = 0;
        reach = proj(next.b);
        reachPoint = next.b;
        continue;
      }
      if (proj(next.b) > reach) {
        reach = proj(next.b);
        reachPoint = next.b;
      }
    }
    flush();
  }
  return { segments, gaps };
}
