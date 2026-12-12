import { cross, dot, rotateDeg } from '../geom/vec';
import type { ItemBox, Pose } from '../items/footprint';
import type { Id, Vec2 } from '../model/types';
import type { FaceSegment } from '../walls/geometry';
import { COLLISION_EPS_CM } from './collisions';

/** Item snapping (R-42, R-43, R-44). */
export interface ItemSnapInput {
  box: ItemBox;
  pose: Pose; // proposed (unsnapped) pose
  faces: readonly FaceSegment[]; // geometry.faces; filtered by z-overlap internally
  others: readonly { id: Id; box: ItemBox; pose: Pose }[]; // R-43 (Should); [] until then
  toleranceCm: number;
  gridCm: number | null; // grid: 5 when G is on
  enabled: boolean; // false when Alt
}
export type ItemEdge = 'front' | 'back' | 'left' | 'right';
export interface ItemSnapResult {
  pose: Pose;
  snapped: {
    edge: ItemEdge;
    target: { kind: 'wall'; face: FaceSegment } | { kind: 'item'; id: Id };
  }[];
  grid: boolean;
}
type SnapTarget = ItemSnapResult['snapped'][number]['target'];

/** An edge may snap rotation when it is within this angle of parallel (R-42). */
const MAX_PARALLEL_DEG = 10;
const COS_MAX_PARALLEL = Math.cos((MAX_PARALLEL_DEG * Math.PI) / 180);
/** The target must run alongside the edge by more than this to count (no snapping to a wall behind a corner). */
const MIN_LATERAL_OVERLAP_CM = COLLISION_EPS_CM;
const EDGES: readonly ItemEdge[] = ['front', 'back', 'left', 'right'];
const LOCAL_NORMAL: Record<ItemEdge, Vec2> = {
  front: { x: 0, y: 1 },
  back: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const isDepthAxis = (e: ItemEdge): boolean => e === 'front' || e === 'back';
const perpendicularEdges = (e: ItemEdge): readonly ItemEdge[] =>
  isDepthAxis(e) ? ['left', 'right'] : ['front', 'back'];

/** World frame of one item edge: unit outward normal, midpoint, unit direction along the edge, half length. */
export interface EdgeFrame {
  normal: Vec2;
  mid: Vec2;
  dir: Vec2;
  halfLengthCm: number;
}
export function itemEdgeFrame(box: Pick<ItemBox, 'widthCm' | 'depthCm'>, pose: Pose, edge: ItemEdge): EdgeFrame {
  const normal = rotateDeg(LOCAL_NORMAL[edge], pose.rotationDeg);
  const distance = (isDepthAxis(edge) ? box.depthCm : box.widthCm) / 2;
  return {
    normal,
    mid: { x: pose.xCm + normal.x * distance, y: pose.yCm + normal.y * distance },
    dir: { x: -normal.y, y: normal.x },
    halfLengthCm: (isDepthAxis(edge) ? box.widthCm : box.depthCm) / 2,
  };
}

interface Target {
  p: Vec2;
  q: Vec2;
  normal: Vec2; // unit, pointing out of the target body (toward us)
  ref: SnapTarget;
}

const signedAngleDeg = (from: Vec2, to: Vec2): number => (Math.atan2(cross(from, to), dot(from, to)) * 180) / Math.PI;
const verticalOverlap = (aMin: number, aMax: number, bMin: number, bMax: number): number =>
  Math.min(aMax, bMax) - Math.max(aMin, bMin);

function normalizeDeg(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return r >= 360 ? 0 : r;
}

interface Fit {
  edge: ItemEdge;
  target: Target;
  /** Rotation to apply (0 for the perpendicular stage). */
  rotationDeltaDeg: number;
  /** Translation along the (rotated) edge normal that puts the edge flush. */
  shiftCm: number;
  normal: Vec2;
  score: number;
}

/**
 * Best (edge, target) pair: the edge normal opposes the target normal within 10 degrees, the edge (rotated to
 * exactly parallel when `rotate`, about the footprint centre) lies within `tol` of the target line (also when it
 * penetrates by up to `tol`), and the two overlap laterally.
 */
function findFit(
  box: ItemBox,
  pose: Pose,
  edges: readonly ItemEdge[],
  targets: readonly Target[],
  tol: number,
  rotate: boolean,
): Fit | null {
  let best: Fit | null = null;
  for (const edge of edges) {
    const frame = itemEdgeFrame(box, pose, edge);
    for (const t of targets) {
      const opposing = -dot(frame.normal, t.normal);
      if (opposing < COS_MAX_PARALLEL) continue;
      const angle = signedAngleDeg(frame.normal, { x: -t.normal.x, y: -t.normal.y });
      const rotationDeltaDeg = rotate && Math.abs(angle) > 1e-9 ? angle : 0;
      const n = rotationDeltaDeg === 0 ? frame.normal : rotateDeg(frame.normal, rotationDeltaDeg);
      const distance = (isDepthAxis(edge) ? box.depthCm : box.widthCm) / 2;
      const mid = { x: pose.xCm + n.x * distance, y: pose.yCm + n.y * distance };
      const gap = (mid.x - t.p.x) * t.normal.x + (mid.y - t.p.y) * t.normal.y;
      if (gap > tol || gap < -tol) continue;
      const u = { x: -n.y, y: n.x };
      const centre = pose.xCm * u.x + pose.yCm * u.y;
      const overlap =
        Math.min(centre + frame.halfLengthCm, Math.max(t.p.x * u.x + t.p.y * u.y, t.q.x * u.x + t.q.y * u.y)) -
        Math.max(centre - frame.halfLengthCm, Math.min(t.p.x * u.x + t.p.y * u.y, t.q.x * u.x + t.q.y * u.y));
      if (overlap <= MIN_LATERAL_OVERLAP_CM) continue;
      const score = Math.abs(gap) / tol + Math.abs(angle) / MAX_PARALLEL_DEG;
      if (best && score >= best.score) continue;
      best = { edge, target: t, rotationDeltaDeg, shiftCm: -gap / dot(n, t.normal), normal: n, score };
    }
  }
  return best;
}

function applyFit(pose: Pose, fit: Fit): Pose {
  return {
    xCm: pose.xCm + fit.normal.x * fit.shiftCm,
    yCm: pose.yCm + fit.normal.y * fit.shiftCm,
    rotationDeg: fit.rotationDeltaDeg === 0 ? pose.rotationDeg : normalizeDeg(pose.rotationDeg + fit.rotationDeltaDeg),
  };
}

const wallTargets = (faces: readonly FaceSegment[], box: ItemBox): Target[] => {
  const zMin = box.elevationCm;
  const zMax = box.elevationCm + box.heightCm;
  const out: Target[] = [];
  for (const f of faces) {
    if (verticalOverlap(zMin, zMax, f.zMinCm, f.zMaxCm) <= COLLISION_EPS_CM) continue;
    out.push({ p: f.p, q: f.q, normal: f.normal, ref: { kind: 'wall', face: f } });
  }
  return out;
};

const itemTargets = (others: ItemSnapInput['others'], box: ItemBox): Target[] => {
  const zMin = box.elevationCm;
  const zMax = box.elevationCm + box.heightCm;
  const out: Target[] = [];
  for (const o of others) {
    if (verticalOverlap(zMin, zMax, o.box.elevationCm, o.box.elevationCm + o.box.heightCm) <= COLLISION_EPS_CM)
      continue;
    for (const edge of EDGES) {
      const frame = itemEdgeFrame(o.box, o.pose, edge);
      const a = {
        x: frame.mid.x - frame.dir.x * frame.halfLengthCm,
        y: frame.mid.y - frame.dir.y * frame.halfLengthCm,
      };
      const b = {
        x: frame.mid.x + frame.dir.x * frame.halfLengthCm,
        y: frame.mid.y + frame.dir.y * frame.halfLengthCm,
      };
      out.push({ p: a, q: b, normal: frame.normal, ref: { kind: 'item', id: o.id } });
    }
  }
  return out;
};

/**
 * 1) candidate faces: z-range overlaps [elev, elev+H], within tolerance, edge within 10 deg of parallel;
 * 2) best face: rotate to exactly parallel, translate edge flush (also pulls out penetration <= tol);
 * 3) second face roughly perpendicular to the first (corner) snaps the other axis;
 * 4) item edges (R-43) only on axes not wall-snapped; 5) grid on remaining axes (centre to 5 cm).
 */
export function snapItem(i: ItemSnapInput): ItemSnapResult {
  let pose: Pose = { ...i.pose };
  const snapped: ItemSnapResult['snapped'] = [];
  if (!i.enabled || !(i.toleranceCm > 0)) return { pose, snapped, grid: false };
  const tol = i.toleranceCm;

  /** Normals of the axes already decided by a snap (translation along them is no longer free). */
  const locked: Vec2[] = [];

  /** One snap stage: a parallel snap (rotation + translation), then an optional perpendicular one. */
  const runStages = (targets: readonly Target[], firstEdge: ItemEdge | null): ItemEdge | null => {
    let edge = firstEdge;
    if (edge === null) {
      const first = findFit(i.box, pose, EDGES, targets, tol, true);
      if (!first) return null;
      pose = applyFit(pose, first);
      snapped.push({ edge: first.edge, target: first.target.ref });
      locked.push(first.normal);
      edge = first.edge;
    }
    const second = findFit(i.box, pose, perpendicularEdges(edge), targets, tol, false);
    if (second) {
      pose = applyFit(pose, second);
      snapped.push({ edge: second.edge, target: second.target.ref });
      locked.push(second.normal);
    }
    return edge;
  };

  // Walls first (priority wall > item > grid); items only on the axes the walls left free.
  const wallEdge = runStages(wallTargets(i.faces, i.box), null);
  if (locked.length < 2 && i.others.length > 0) {
    runStages(itemTargets(i.others, i.box), wallEdge);
  }

  let grid = false;
  if (i.gridCm !== null && i.gridCm > 0 && locked.length < 2) {
    grid = true;
    pose = snapToGrid(pose, i.gridCm, locked[0] ?? null);
  }
  return { pose, snapped, grid };
}

/** Rounds the centre to the grid on the free axes: both world axes, or only along the wall when one axis is locked. */
function snapToGrid(pose: Pose, grid: number, lockedNormal: Vec2 | null): Pose {
  if (lockedNormal === null) {
    return { ...pose, xCm: Math.round(pose.xCm / grid) * grid, yCm: Math.round(pose.yCm / grid) * grid };
  }
  const u = { x: -lockedNormal.y, y: lockedNormal.x };
  const along = pose.xCm * u.x + pose.yCm * u.y;
  const delta = Math.round(along / grid) * grid - along;
  return { ...pose, xCm: pose.xCm + u.x * delta, yCm: pose.yCm + u.y * delta };
}
