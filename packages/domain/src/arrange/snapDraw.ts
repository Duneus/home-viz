import type { Id, Vec2, Wall } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import { type EndRef, isUsableWall } from '../walls/topology';

/** Wall drawing snap (R-22). */
export interface DrawSnapInput {
  point: Vec2;
  anchor: Vec2 | null; // anchor = previous chain vertex
  walls: Record<Id, Wall>;
  geometry: WallGeometry;
  dominantAngleDeg: number;
  toleranceCm: number;
  enabled: boolean; // enabled=false when Alt
}
/** `angle`: absolute direction of the snapped segment in plan coordinates (atan2(dy, dx) in degrees, [0, 360)). */
export type DrawSnapTarget =
  | { kind: 'endpoint'; ref: EndRef }
  | { kind: 'centreline'; wallId: Id; sCm: number }
  | { kind: 'angle'; angleDeg: number };

/** The angle snap fires within this many degrees of dominant + k * 45 (R-22). */
export const DRAW_ANGLE_SNAP_DEG = 5;
const ANGLE_STEP_DEG = 45;

type Result = { point: Vec2; target: DrawSnapTarget | null };

const dist = (p: Vec2, q: Vec2): number => Math.hypot(p.x - q.x, p.y - q.y);

/** Nearest wall end within `tol`; ties go to the lower wall id, end a before b. */
function nearestEndpoint(i: DrawSnapInput): { ref: EndRef; point: Vec2 } | null {
  let best: { ref: EndRef; point: Vec2; d: number } | null = null;
  for (const id of Object.keys(i.walls).sort()) {
    const w = i.walls[id] as Wall;
    if (!isUsableWall(w)) continue;
    for (const end of ['a', 'b'] as const) {
      const p = end === 'a' ? w.a : w.b;
      const d = dist(i.point, p);
      if (d <= i.toleranceCm && (!best || d < best.d)) best = { ref: { wallId: id, end }, point: p, d };
    }
  }
  if (!best) return null;
  // A node is one place: report its first member and its exact coordinates (§2.1a).
  const join = i.geometry.topology.ends[best.ref.wallId]?.[best.ref.end];
  const node = join?.kind === 'node' ? i.geometry.topology.nodes[join.nodeId] : undefined;
  const first = node?.members[0];
  return first && node ? { ref: { ...first }, point: node.point } : { ref: best.ref, point: best.point };
}

/** Nearest point on a wall centre-line interior within `tol`. */
function nearestCentreline(i: DrawSnapInput): { wallId: Id; sCm: number; point: Vec2 } | null {
  let best: { wallId: Id; sCm: number; point: Vec2; d: number } | null = null;
  for (const id of Object.keys(i.walls).sort()) {
    const w = i.walls[id] as Wall;
    if (!isUsableWall(w)) continue;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const length = Math.hypot(dx, dy);
    const s = Math.min(length, Math.max(0, ((i.point.x - w.a.x) * dx + (i.point.y - w.a.y) * dy) / length));
    const point = { x: w.a.x + (dx / length) * s, y: w.a.y + (dy / length) * s };
    const d = dist(i.point, point);
    if (d <= i.toleranceCm && (!best || d < best.d)) best = { wallId: id, sCm: s, point, d };
  }
  return best;
}

/** Nearest dominant + k * 45 degrees direction from the anchor, if within the snap angle; the point is projected onto it. */
function snapAngle(i: DrawSnapInput): Result | null {
  const { anchor, point } = i;
  if (!anchor) return null;
  const dx = point.x - anchor.x;
  const dy = point.y - anchor.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || !Number.isFinite(i.dominantAngleDeg)) return null;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const steps = Math.round((angle - i.dominantAngleDeg) / ANGLE_STEP_DEG);
  const snapped = i.dominantAngleDeg + steps * ANGLE_STEP_DEG;
  if (Math.abs(angle - snapped) > DRAW_ANGLE_SNAP_DEG) return null;
  const rad = (snapped * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const along = dx * ux + dy * uy;
  return {
    point: { x: anchor.x + ux * along, y: anchor.y + uy * along },
    target: { kind: 'angle', angleDeg: ((snapped % 360) + 360) % 360 },
  };
}

/** Priority endpoint > centre-line > angle (dominant + k*45 deg within +-5 deg). Disabled (Alt): the point is returned as is. */
export function snapDrawPoint(i: DrawSnapInput): Result {
  const unchanged: Result = { point: { x: i.point.x, y: i.point.y }, target: null };
  if (!i.enabled || !Number.isFinite(i.point.x) || !Number.isFinite(i.point.y)) return unchanged;
  const endpoint = nearestEndpoint(i);
  if (endpoint)
    return { point: { x: endpoint.point.x, y: endpoint.point.y }, target: { kind: 'endpoint', ref: endpoint.ref } };
  const line = nearestCentreline(i);
  if (line) return { point: line.point, target: { kind: 'centreline', wallId: line.wallId, sCm: line.sCm } };
  return snapAngle(i) ?? unchanged;
}
