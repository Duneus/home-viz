import { JOIN_TOLERANCE_CM, type Opening, type Vec2, type Wall } from '@hvm/domain';
import { angleBetweenDeg, closestOnSegment, dist, dot, intersectLines, len, sub, unit } from './stages/geom';
import type { DetectedWall, DetectionResult, SuggestedOpening } from './types';

const SAMPLE_STEP_CM = 2;
const DUPLICATE_SHARE = 0.5;
const MIN_WALL_CM = 1;
const PARALLEL_DEG = 15;
const COINCIDENT_CM = 1e-4;

interface Working {
  wall: DetectedWall;
  a: Vec2;
  b: Vec2;
  a0: Vec2; // original a, to re-base opening offsets
  b0: Vec2;
}

/** Share of the wall's length (sampled every 2 cm, ends included) within `tol` of an existing centre-line. */
function coveredShare(a: Vec2, b: Vec2, existing: readonly Wall[], tol: number): number {
  const l = dist(a, b);
  const n = Math.max(1, Math.ceil(l / SAMPLE_STEP_CM));
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
    if (existing.some((w) => closestOnSegment(p, w.a, w.b).dist <= tol)) hit++;
  }
  return hit / (n + 1);
}

/**
 * R-20. 1) drop proposals whose centre-line lies within max(T/2, 5 cm) of an existing wall over >= 50 % of length;
 * 2) JOIN RADIUS = max(T, 15 cm): each surviving endpoint within that radius of an existing endpoint is moved to
 * EXACTLY that endpoint's coordinates (node); else within that radius of an existing centre-line interior it is
 * extended/trimmed along its own direction to the intersection with that centre-line (tee, exact projection).
 * Existing walls are never moved; 3) re-derive dangling flags. Pure and cheap: also run on the main thread at
 * Accept (A§7.10). Endpoints that coincide in the proposal move together so proposal joins survive.
 */
export function filterAgainstExisting(
  result: DetectionResult,
  existing: { walls: Wall[]; openings: Opening[] },
): DetectionResult {
  const T = result.stats.typicalThicknessCm;
  const dupTol = Math.max(T / 2, 5);
  const R = Math.max(T, 15);
  const ex = existing.walls;

  const kept: Working[] = [];
  let dropped = 0;
  for (const w of result.walls) {
    if (ex.length > 0 && coveredShare(w.a, w.b, ex, dupTol) >= DUPLICATE_SHARE) {
      dropped++;
      continue;
    }
    kept.push({ wall: w, a: { ...w.a }, b: { ...w.b }, a0: w.a, b0: w.b });
  }

  // 2. snap endpoints, moving coincident proposal endpoints together
  const groups = new Map<string, Array<{ w: Working; which: 'a' | 'b' }>>();
  for (const w of kept) {
    for (const which of ['a', 'b'] as const) {
      const p = which === 'a' ? w.a : w.b;
      const key = `${Math.round(p.x / COINCIDENT_CM)},${Math.round(p.y / COINCIDENT_CM)}`;
      const g = groups.get(key);
      if (g) g.push({ w, which });
      else groups.set(key, [{ w, which }]);
    }
  }
  const existingEnds = ex.flatMap((w) => [w.a, w.b]);
  for (const members of groups.values()) {
    const first = members[0] as (typeof members)[number];
    const p = first.which === 'a' ? first.w.a : first.w.b;
    let target: Vec2 | null = null;

    let nearEnd: Vec2 | null = null;
    let nearEndDist = R;
    for (const e of existingEnds) {
      const d = dist(p, e);
      if (d <= nearEndDist) {
        nearEnd = e;
        nearEndDist = d;
      }
    }
    if (nearEnd) target = { x: nearEnd.x, y: nearEnd.y };
    else {
      let host: Wall | null = null;
      let hostDist = R;
      for (const w of ex) {
        const c = closestOnSegment(p, w.a, w.b);
        if (c.dist <= hostDist) {
          host = w;
          hostDist = c.dist;
        }
      }
      if (host) {
        if (members.length > 1) target = closestOnSegment(p, host.a, host.b).point;
        else {
          const own = first.w;
          const d = unit(sub(own.b, own.a));
          const hd = sub(host.b, host.a);
          const hit = intersectLines(p, d, host.a, hd);
          if (
            hit &&
            hit.u >= 0 &&
            hit.u <= 1 &&
            angleBetweenDeg(d, hd) >= PARALLEL_DEG &&
            dist(p, hit.point) <= 2 * R
          ) {
            target = hit.point;
          }
        }
      }
    }
    if (!target) continue;
    for (const m of members) {
      if (m.which === 'a') m.w.a = { ...target };
      else m.w.b = { ...target };
    }
  }

  // 3. drop collapsed walls, re-base openings
  const survivors = kept.filter((w) => {
    if (len(sub(w.b, w.a)) >= MIN_WALL_CM) return true;
    dropped++;
    return false;
  });
  const alive = new Map(survivors.map((w) => [w.wall.tempId, w]));
  const openings: SuggestedOpening[] = [];
  for (const o of result.openings) {
    const w = alive.get(o.wallTempId);
    if (!w) continue;
    const d0 = unit(sub(w.b0, w.a0));
    const c = { x: w.a0.x + d0.x * o.offsetCm, y: w.a0.y + d0.y * o.offsetCm };
    const l = len(sub(w.b, w.a));
    const offset = dot(sub(c, w.a), unit(sub(w.b, w.a)));
    if (offset <= 0 || offset >= l) continue;
    if (existingOpeningOverlaps(c, o.widthCm, dupTol, existing)) continue;
    openings.push({ ...o, offsetCm: offset, widthCm: Math.min(o.widthCm, 2 * Math.min(offset, l - offset)) });
  }

  // 4. dangling flags from the final geometry
  const walls: DetectedWall[] = survivors.map((w) => {
    const others = survivors.filter((x) => x !== w);
    const joinedAt = (p: Vec2): boolean =>
      others.some((x) => closestOnSegment(p, x.a, x.b).dist <= JOIN_TOLERANCE_CM) ||
      ex.some((x) => closestOnSegment(p, x.a, x.b).dist <= JOIN_TOLERANCE_CM);
    return { ...w.wall, a: w.a, b: w.b, danglingA: !joinedAt(w.a), danglingB: !joinedAt(w.b) };
  });

  return {
    ...result,
    walls,
    openings,
    stats: { ...result.stats, droppedAsDuplicates: result.stats.droppedAsDuplicates + dropped },
  };
}

/** True when a proposed opening sits on an existing wall at a spot where an opening already exists. */
function existingOpeningOverlaps(
  centre: Vec2,
  width: number,
  tol: number,
  existing: { walls: Wall[]; openings: Opening[] },
): boolean {
  for (const o of existing.openings) {
    const w = existing.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const c = closestOnSegment(centre, w.a, w.b);
    if (c.dist > tol) continue;
    const along = c.t * dist(w.a, w.b);
    if (Math.abs(along - o.offsetCm) < (o.widthCm + width) / 2) return true;
  }
  return false;
}
