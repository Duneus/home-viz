import { type BlockingSegment, closestPointOnSegment, type Vec2 } from '@hvm/domain';

/** Walk radius (R-57) and the room a start point must leave around it. */
export const WALK_RADIUS_CM = 25;
/** Eye height (R-57). */
export const EYE_HEIGHT_M = 1.65;

const PROBE_DIRECTIONS = 24;
const PROBE_RANGE_CM = 3000;
/** A point counts as "inside" when this share of the probe rays hit a wall within `PROBE_RANGE_CM`. */
const ENCLOSED_SHARE = 0.9;
const LOOSE_ENCLOSED_SHARE = 0.75;
/** Candidate clearances from a wall, best first: the middle of a room, then anywhere with elbow room. */
const CLEARANCE_TIERS_CM = [80, 50, 35] as const;
/** The orbit target is kept when it has at least this much room around it. */
const TARGET_CLEARANCE_CM = 50;
const MAX_GRID_STEPS = 40;

export interface WalkStart {
  x: number;
  y: number;
  /** Camera `rotation.y` (three.js): 0 looks along -z, positive turns left. */
  yawRad: number;
}

/** The orbit camera being left: where it stands and what it looks at (metres, three.js frame). */
export interface OrbitView {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
}

/** Camera `rotation.y` that looks along the plan direction (dx, dy) (plan y = three.js z). */
export const yawOfPlanDirection = (dx: number, dy: number): number => Math.atan2(-dx, -dy);

/** Distance along the ray from (ox, oy) to the segment, or null. */
function raySegment(ox: number, oy: number, dx: number, dy: number, s: BlockingSegment): number | null {
  const ex = s.q.x - s.p.x;
  const ey = s.q.y - s.p.y;
  const denom = dx * ey - dy * ex;
  if (Math.abs(denom) < 1e-12) return null;
  const px = s.p.x - ox;
  const py = s.p.y - oy;
  const t = (px * ey - py * ex) / denom;
  const u = (px * dy - py * dx) / denom;
  return t >= 0 && u >= 0 && u <= 1 ? t : null;
}

function clearanceAt(pt: Vec2, segs: readonly BlockingSegment[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const s of segs) {
    const c = closestPointOnSegment(s, pt);
    best = Math.min(best, Math.hypot(pt.x - c.x, pt.y - c.y));
  }
  return best;
}

interface Probe {
  /** Share of the probe rays that end at a wall. */
  enclosed: number;
  /** Plan direction of the longest free line of sight. */
  longest: Vec2;
}

function probe(pt: Vec2, segs: readonly BlockingSegment[]): Probe {
  let hits = 0;
  let longest = { d: -1, x: 0, y: -1 };
  for (let i = 0; i < PROBE_DIRECTIONS; i++) {
    const a = (i / PROBE_DIRECTIONS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let d = PROBE_RANGE_CM;
    let hit = false;
    for (const s of segs) {
      const t = raySegment(pt.x, pt.y, dx, dy, s);
      if (t !== null && t < d) {
        d = t;
        hit = true;
      }
    }
    if (hit) hits++;
    if (d > longest.d) longest = { d, x: dx, y: dy };
  }
  return { enclosed: hits / PROBE_DIRECTIONS, longest: { x: longest.x, y: longest.y } };
}

/**
 * Where walk mode puts the camera (R-57: "a sensible point inside the apartment"). The point the orbit camera looks
 * at is used when it is a free spot inside the walls (and the walker keeps looking where the orbit camera looked);
 * otherwise the free spot with the most room around it that is nearest to it, facing the longest line of sight.
 * "Inside" means that most rays from the point end at a wall; doors and passages stay open in `segs`, so a
 * room with a door still counts. With no walls at all the orbit target (or the middle of `bounds`) is used.
 */
export function chooseWalkStart(
  segs: readonly BlockingSegment[],
  bounds: { min: Vec2; max: Vec2 } | null,
  orbit: OrbitView | null,
): WalkStart {
  const centre: Vec2 = bounds
    ? { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 }
    : { x: 300, y: 200 };
  const preferred: Vec2 = orbit ? { x: orbit.target[0] * 100, y: orbit.target[2] * 100 } : centre;
  const orbitYaw = (): number | null => {
    if (!orbit) return null;
    const dx = orbit.target[0] - orbit.position[0];
    const dz = orbit.target[2] - orbit.position[2];
    return Math.hypot(dx, dz) < 0.3 ? null : yawOfPlanDirection(dx, dz);
  };

  if (segs.length === 0) return { ...preferred, yawRad: orbitYaw() ?? 0 };

  if (orbit && clearanceAt(preferred, segs) >= TARGET_CLEARANCE_CM) {
    const p = probe(preferred, segs);
    if (p.enclosed >= LOOSE_ENCLOSED_SHARE) {
      return { ...preferred, yawRad: orbitYaw() ?? yawOfPlanDirection(p.longest.x, p.longest.y) };
    }
  }

  if (bounds) {
    const step = Math.min(
      100,
      Math.max(25, Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) / MAX_GRID_STEPS),
    );
    const candidates: Vec2[] = [];
    for (let x = bounds.min.x + step / 2; x < bounds.max.x; x += step) {
      for (let y = bounds.min.y + step / 2; y < bounds.max.y; y += step) candidates.push({ x, y });
    }
    const dist = (a: Vec2) => Math.hypot(a.x - preferred.x, a.y - preferred.y);
    candidates.sort((a, b) => dist(a) - dist(b));
    const clearance = new Map<Vec2, number>();
    const room = (c: Vec2): number => {
      let v = clearance.get(c);
      if (v === undefined) {
        v = clearanceAt(c, segs);
        clearance.set(c, v);
      }
      return v;
    };
    for (const tier of CLEARANCE_TIERS_CM) {
      for (const c of candidates) {
        if (room(c) < tier) continue;
        const p = probe(c, segs);
        if (p.enclosed >= ENCLOSED_SHARE) return { ...c, yawRad: yawOfPlanDirection(p.longest.x, p.longest.y) };
      }
    }
    const free = candidates.find((c) => room(c) >= WALK_RADIUS_CM);
    if (free) {
      const { longest } = probe(free, segs);
      return { ...free, yawRad: yawOfPlanDirection(longest.x, longest.y) };
    }
  }
  return { ...centre, yawRad: orbitYaw() ?? 0 };
}
