import { aabbOfPoints } from '../geom/aabb';
import { clipConvexBySlab, isConvex, signedArea } from '../geom/polygon';
import { earClip } from '../geom/triangulate';
import type { Id, Opening, OpeningType, Vec2, Wall } from '../model/types';
import { ACUTE_LIMIT_DEG, COLLINEAR_EPS_DEG, MITRE_LIMIT_FACTOR } from './constants';
import { buildTopology, type EndJoin, type WallEnd, type WallNode, type WallTopology } from './topology';

export interface FaceSegment {
  wallId: Id;
  kind: 'left' | 'right' | 'capA' | 'capB'; // caps only at free ends (join caps are internal, not faces)
  p: Vec2;
  q: Vec2; // world cm
  normal: Vec2; // unit, pointing out of the solid
  zMinCm: number;
  zMaxCm: number; // vertical extent of material along this segment
  openingId: Id | null; // non-null on sub-segments running along a confirmed opening
}
/** Convex prism: collisions (R-47), walk mode (R-57). */
export interface Blocker {
  wallId: Id;
  polygon: Vec2[]; // convex, positive signed area in plan coords
  zMinCm: number;
  zMaxCm: number;
  openingId: Id | null; // sill/lintel prisms of an opening
}
export interface OpeningCut {
  openingId: Id;
  status: 'suggested' | 'confirmed';
  type: OpeningType;
  s0Cm: number;
  s1Cm: number; // clamped centre-line interval measured from wall.a
  quad: [Vec2, Vec2, Vec2, Vec2]; // left(s0), left(s1), right(s1), right(s0) - full thickness
  sillCm: number;
  topCm: number; // topCm = min(sill + height, wall height)
}
export interface WallSolid {
  wallId: Id;
  lengthCm: number;
  dir: Vec2; // unit a->b
  leftNormal: Vec2; // (dir.y, -dir.x): visual left on screen
  outline: Vec2[]; // full plan polygon with caps; openings ignored
  pieces: Vec2[][]; // outline minus CONFIRMED opening quads, ordered a->b
  cuts: OpeningCut[]; // confirmed + suggested, sorted by s0
  faces: FaceSegment[];
  blockers: Blocker[];
  clearStartCm: number; // largest joined/hosting half-thickness at a (0 if free)
  clearEndCm: number; // lengthCm - (same at b)
  clearLengthCm: number; // clearEnd - clearStart (>= 0)
  degenerate: boolean; // caps consume the band (very short wall): pieces = blockers = faces = []
}
export interface WallGeometry {
  topology: WallTopology;
  solids: Record<Id, WallSolid>;
  faces: FaceSegment[]; // all solids, flattened
  blockers: Blocker[];
  bounds: { min: Vec2; max: Vec2 } | null; // of all outlines
}

/** Smallest cap-to-cap span (cm) and polygon area (cm^2) that still count as material. */
const MIN_SPAN_CM = 1e-6;
const MIN_AREA_CM2 = 1e-9;
const SIN_COLLINEAR = Math.sin((COLLINEAR_EPS_DEG * Math.PI) / 180);
const ACUTE_LIMIT_RAD = (ACUTE_LIMIT_DEG * Math.PI) / 180;

/** Everything about one usable wall that the join and solid builders need. */
interface Frame {
  id: Id;
  wall: Wall;
  d: Vec2; // unit a->b
  n: Vec2; // left normal (d.y, -d.x)
  length: number;
  h: number; // half thickness
}

/** A wall end seen from the node: outgoing direction, its left normal and the face lines through the endpoint. */
interface Arm {
  frame: Frame;
  end: WallEnd;
  p: Vec2;
  u: Vec2;
  n: Vec2;
  angle: number;
}

/** Cap of one wall end in the wall frame: where the left and right face lines stop (s from wall.a). */
interface EndCap {
  sLeft: number;
  sRight: number;
  /** The node point is a vertex of the cap polyline (>= 3 walls at the node). */
  nodeVertex: boolean;
}

function frameOf(id: Id, wall: Wall): Frame {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy);
  const d = { x: dx / length, y: dy / length };
  return { id, wall, d, n: { x: d.y, y: -d.x }, length, h: wall.thicknessCm / 2 };
}

function armOf(frame: Frame, end: WallEnd): Arm {
  const forward = end === 'a';
  const u = forward ? frame.d : { x: -frame.d.x, y: -frame.d.y };
  return {
    frame,
    end,
    p: forward ? frame.wall.a : frame.wall.b,
    u,
    n: { x: u.y, y: -u.x },
    angle: Math.atan2(u.y, u.x),
  };
}

const cross2 = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

interface PairCorner {
  si: number; // along arm i from its endpoint
  sj: number;
  clamped: boolean;
}

/**
 * Corner of arm i's right face with arm j's left face (j is the clockwise neighbour of i). Parallel or
 * near-collinear pairs get a square butt through the node; acute pairs whose mitre point is too far are clamped.
 */
function pairCorner(i: Arm, j: Arm, node: Vec2): PairCorner {
  const hi = i.frame.h;
  const hj = j.frame.h;
  const den = cross2(i.u.x, i.u.y, j.u.x, j.u.y);
  if (Math.abs(den) < SIN_COLLINEAR) return { si: 0, sj: 0, clamped: false };
  const qix = i.p.x - i.n.x * hi;
  const qiy = i.p.y - i.n.y * hi;
  const qjx = j.p.x + j.n.x * hj;
  const qjy = j.p.y + j.n.y * hj;
  const si = cross2(qjx - qix, qjy - qiy, j.u.x, j.u.y) / den;
  const sj = cross2(qjx - qix, qjy - qiy, i.u.x, i.u.y) / den;
  const angle = Math.atan2(Math.abs(den), i.u.x * j.u.x + i.u.y * j.u.y);
  if (angle < ACUTE_LIMIT_RAD) {
    const limit = MITRE_LIMIT_FACTOR * Math.max(i.frame.wall.thicknessCm, j.frame.wall.thicknessCm);
    const cx = qix + i.u.x * si;
    const cy = qiy + i.u.y * si;
    if (Math.hypot(cx - node.x, cy - node.y) > limit) {
      const lim2 = limit * limit;
      return {
        si: Math.sign(si) * Math.sqrt(Math.max(lim2 - hi * hi, 0)),
        sj: Math.sign(sj) * Math.sqrt(Math.max(lim2 - hj * hj, 0)),
        clamped: true,
      };
    }
  }
  return { si, sj, clamped: false };
}

/** Arm-frame cap -> wall-frame cap. At end b the arm looks back along the wall, so left/right swap. */
function toWallCap(arm: Arm, sLeftArm: number, sRightArm: number, nodeVertex: boolean): EndCap {
  if (arm.end === 'a') return { sLeft: sLeftArm, sRight: sRightArm, nodeVertex };
  const len = arm.frame.length;
  return { sLeft: len - sRightArm, sRight: len - sLeftArm, nodeVertex };
}

function nodeCaps(node: WallNode, frames: Map<Id, Frame>, out: Map<string, EndCap>): void {
  const arms = node.members
    .map((m) => armOf(frames.get(m.wallId) as Frame, m.end))
    .sort(
      (p, q) =>
        p.angle - q.angle || (p.frame.id < q.frame.id ? -1 : p.frame.id > q.frame.id ? 1 : p.end < q.end ? -1 : 1),
    );
  const m = arms.length;
  const corners = arms.map((arm, k) => pairCorner(arm, arms[(k + 1) % m] as Arm, node.point));
  arms.forEach((arm, k) => {
    const right = corners[k] as PairCorner;
    const left = corners[(k + m - 1) % m] as PairCorner;
    let sLeft = left.sj;
    let sRight = right.si;
    let nodeVertex = m >= 3;
    if (left.clamped || right.clamped) {
      sLeft = sRight = Math.min(sLeft, sRight); // square off at the outermost clamped extent
      nodeVertex = false;
    }
    out.set(`${arm.frame.id}:${arm.end}`, toWallCap(arm, sLeft, sRight, nodeVertex));
  });
}

function teeCap(frame: Frame, end: WallEnd, join: Extract<EndJoin, { kind: 'tee' }>, host: Frame): EndCap {
  const arm = armOf(frame, end);
  const side = join.approach === 'left' ? 1 : -1;
  // a point on the host's near face line, direction = host direction
  const qx = host.wall.a.x + host.n.x * host.h * side;
  const qy = host.wall.a.y + host.n.y * host.h * side;
  const den = cross2(arm.u.x, arm.u.y, host.d.x, host.d.y);
  if (Math.abs(den) < SIN_COLLINEAR) return freeCap(frame, end);
  const sAlong = (sign: 1 | -1): number => {
    const ox = arm.p.x + arm.n.x * frame.h * sign;
    const oy = arm.p.y + arm.n.y * frame.h * sign;
    return cross2(qx - ox, qy - oy, host.d.x, host.d.y) / den;
  };
  return toWallCap(arm, sAlong(1), sAlong(-1), false);
}

/** Largest half thickness among the other walls joined at the end, or of the host of a tee end; 0 if free. */
function joinHalfThickness(join: EndJoin, ownId: Id, topology: WallTopology, frames: Map<Id, Frame>): number {
  if (join.kind === 'free') return 0;
  if (join.kind === 'tee') return (frames.get(join.hostWallId) as Frame).h;
  let max = 0;
  for (const m of (topology.nodes[join.nodeId] as WallNode).members) {
    if (m.wallId === ownId) continue;
    const h = (frames.get(m.wallId) as Frame).h;
    if (h > max) max = h;
  }
  return max;
}

/** Opening span along the wall after clamping to the clear span (cm from wall.a). */
interface CutSpan {
  opening: Opening;
  s0: number;
  s1: number;
}

function clampedSpans(openingsOfWall: readonly Opening[], clearStart: number, clearEnd: number): CutSpan[] {
  const out: CutSpan[] = [];
  for (const o of openingsOfWall) {
    if (!(Number.isFinite(o.offsetCm) && Number.isFinite(o.widthCm) && Number.isFinite(o.heightCm))) continue;
    if (!(o.widthCm > 0)) continue;
    const s0 = Math.max(o.offsetCm - o.widthCm / 2, clearStart);
    const s1 = Math.min(o.offsetCm + o.widthCm / 2, clearEnd);
    if (s1 - s0 > MIN_SPAN_CM) out.push({ opening: o, s0, s1 });
  }
  return out.sort((p, q) => p.s0 - q.s0 || (p.opening.id < q.opening.id ? -1 : 1));
}

const dedupe = (poly: Vec2[]): Vec2[] => {
  const out: Vec2[] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) out.push(p);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && first && last && Math.abs(last.x - first.x) <= 1e-9 && Math.abs(last.y - first.y) <= 1e-9)
    out.pop();
  return out;
};

/** Polygon with positive area, cleaned; null if nothing is left. */
function solidPart(poly: Vec2[]): Vec2[] | null {
  const cleaned = dedupe(poly);
  return cleaned.length >= 3 && signedArea(cleaned) > MIN_AREA_CM2 ? cleaned : null;
}

/** Convex pieces of a polygon: itself when convex, else its ear-clipped triangles. */
function convexParts(poly: Vec2[]): Vec2[][] {
  const part = solidPart(poly);
  if (!part) return [];
  if (isConvex(part, 1e-9)) return [part];
  return earClip(part).filter((t) => signedArea(t) > MIN_AREA_CM2);
}

function degenerateSolid(frame: Frame, clearStart: number, clearEnd: number): WallSolid {
  return {
    wallId: frame.id,
    lengthCm: frame.length,
    dir: frame.d,
    leftNormal: frame.n,
    outline: [],
    pieces: [],
    cuts: [],
    faces: [],
    blockers: [],
    clearStartCm: clearStart,
    clearEndCm: clearEnd,
    clearLengthCm: clearEnd - clearStart,
    degenerate: true,
  };
}

function buildSolid(
  frame: Frame,
  capA: EndCap,
  capB: EndCap,
  joinA: EndJoin,
  joinB: EndJoin,
  clearStart: number,
  clearEnd: number,
  openingsOfWall: readonly Opening[],
): WallSolid {
  const { wall, d, n, length, h } = frame;
  const H = wall.heightCm;
  const at = (s: number, y: number): Vec2 => ({ x: wall.a.x + d.x * s + n.x * y, y: wall.a.y + d.y * s + n.y * y });
  const centreA = capA.nodeVertex ? 0 : (capA.sLeft + capA.sRight) / 2;
  const centreB = capB.nodeVertex ? length : (capB.sLeft + capB.sRight) / 2;
  const finite = [capA.sLeft, capA.sRight, capB.sLeft, capB.sRight].every(Number.isFinite);
  if (
    !finite ||
    capB.sLeft - capA.sLeft <= MIN_SPAN_CM ||
    capB.sRight - capA.sRight <= MIN_SPAN_CM ||
    centreB - centreA <= MIN_SPAN_CM
  ) {
    return degenerateSolid(frame, clearStart, clearEnd);
  }

  const aL = at(capA.sLeft, h);
  const bL = at(capB.sLeft, h);
  const bR = at(capB.sRight, -h);
  const aR = at(capA.sRight, -h);
  const outline: Vec2[] = [aL, bL];
  if (capB.nodeVertex) outline.push(at(length, 0));
  outline.push(bR, aR);
  if (capA.nodeVertex) outline.push(at(0, 0));
  if (!(signedArea(outline) > MIN_AREA_CM2)) return degenerateSolid(frame, clearStart, clearEnd);
  const leftHalf = [aL, bL, at(centreB, 0), at(centreA, 0)];
  const rightHalf = [at(centreA, 0), at(centreB, 0), bR, aR];

  // Openings
  const spans = clampedSpans(openingsOfWall, clearStart, clearEnd);
  const cuts: OpeningCut[] = [];
  for (const sp of spans) {
    const o = sp.opening;
    const sill = o.type === 'window' ? Math.min(Math.max(Number.isFinite(o.sillCm) ? o.sillCm : 0, 0), H) : 0;
    cuts.push({
      openingId: o.id,
      status: o.status,
      type: o.type,
      s0Cm: sp.s0,
      s1Cm: sp.s1,
      quad: [at(sp.s0, h), at(sp.s1, h), at(sp.s1, -h), at(sp.s0, -h)],
      sillCm: sill,
      topCm: Math.min(sill + o.heightCm, H),
    });
  }
  // Confirmed cuts remove material; overlapping ones (never produced by the ops) are trimmed so nothing is emitted twice.
  const removed: { cut: OpeningCut; s0: number; s1: number }[] = [];
  let cursor = Number.NEGATIVE_INFINITY;
  for (const c of cuts) {
    if (c.status !== 'confirmed') continue;
    const s0 = Math.max(c.s0Cm, cursor);
    if (c.s1Cm - s0 <= MIN_SPAN_CM) continue;
    removed.push({ cut: c, s0, s1: c.s1Cm });
    cursor = c.s1Cm;
  }

  // Solid slabs between the cuts, a -> b
  const slabs: [number, number][] = [];
  let from = Number.NEGATIVE_INFINITY;
  for (const r of removed) {
    slabs.push([from, r.s0]);
    from = r.s1;
  }
  slabs.push([from, Number.POSITIVE_INFINITY]);
  const clip = (poly: Vec2[], s0: number, s1: number): Vec2[] =>
    s0 === Number.NEGATIVE_INFINITY && s1 === Number.POSITIVE_INFINITY
      ? poly
      : clipConvexBySlab(poly, wall.a, d, Number.isFinite(s0) ? s0 : -1e12, Number.isFinite(s1) ? s1 : 1e12);

  const pieces: Vec2[][] = [];
  const blockers: Blocker[] = [];
  const pushBlockers = (poly: Vec2[], zMin: number, zMax: number, openingId: Id | null) => {
    for (const part of convexParts(poly))
      blockers.push({ wallId: frame.id, polygon: part, zMinCm: zMin, zMaxCm: zMax, openingId });
  };
  for (const [s0, s1] of slabs) {
    const piece = removed.length === 0 ? solidPart(outline) : solidPart(clip(outline, s0, s1));
    if (piece) pieces.push(piece);
    pushBlockers(clip(leftHalf, s0, s1), 0, H, null);
    pushBlockers(clip(rightHalf, s0, s1), 0, H, null);
  }
  for (const c of cuts) {
    if (c.status !== 'confirmed') continue;
    if (c.type === 'window' && c.sillCm > 0) pushBlockers(c.quad, 0, c.sillCm, c.openingId);
    if (c.topCm < H) pushBlockers(c.quad, c.topCm, H, c.openingId);
  }

  // Faces
  const faces: FaceSegment[] = [];
  const side = (kind: 'left' | 'right', s0: number, s1: number) => {
    const y = kind === 'left' ? h : -h;
    const normal = kind === 'left' ? n : { x: -n.x, y: -n.y };
    const emit = (sa: number, sb: number, zMin: number, zMax: number, openingId: Id | null) => {
      if (sb - sa <= MIN_SPAN_CM || zMax - zMin <= 0) return;
      const p = at(kind === 'left' ? sa : sb, y);
      const q = at(kind === 'left' ? sb : sa, y);
      faces.push({ wallId: frame.id, kind, p, q, normal, zMinCm: zMin, zMaxCm: zMax, openingId });
    };
    let at0 = s0;
    for (const r of removed) {
      const c0 = Math.min(Math.max(r.s0, s0), s1);
      const c1 = Math.min(Math.max(r.s1, s0), s1);
      emit(at0, c0, 0, H, null);
      if (c1 > c0) {
        if (r.cut.type === 'window') emit(c0, c1, 0, r.cut.sillCm, r.cut.openingId);
        emit(c0, c1, r.cut.topCm, H, r.cut.openingId);
      }
      at0 = Math.max(at0, c1);
    }
    emit(at0, s1, 0, H, null);
  };
  side('left', capA.sLeft, capB.sLeft);
  side('right', capA.sRight, capB.sRight);
  if (joinA.kind === 'free')
    faces.push({
      wallId: frame.id,
      kind: 'capA',
      p: aR,
      q: aL,
      normal: { x: -d.x, y: -d.y },
      zMinCm: 0,
      zMaxCm: H,
      openingId: null,
    });
  if (joinB.kind === 'free')
    faces.push({ wallId: frame.id, kind: 'capB', p: bL, q: bR, normal: d, zMinCm: 0, zMaxCm: H, openingId: null });

  return {
    wallId: frame.id,
    lengthCm: length,
    dir: d,
    leftNormal: n,
    outline,
    pieces,
    cuts,
    faces,
    blockers,
    clearStartCm: clearStart,
    clearEndCm: clearEnd,
    clearLengthCm: clearEnd - clearStart,
    degenerate: false,
  };
}

/** THE shared function (§2.1b). O(n^2) joins are fine for <= 500 walls (< 2 ms). */
export function computeWallGeometry(walls: Record<Id, Wall>, openings: Record<Id, Opening>): WallGeometry {
  const topology = buildTopology(walls);
  const ids = Object.keys(topology.ends).sort();
  const frames = new Map<Id, Frame>();
  for (const id of ids) frames.set(id, frameOf(id, walls[id] as Wall));

  const caps = new Map<string, EndCap>();
  for (const node of Object.values(topology.nodes)) nodeCaps(node, frames, caps);
  for (const id of ids) {
    const ends = topology.ends[id] as { a: EndJoin; b: EndJoin };
    for (const end of ['a', 'b'] as const) {
      const join = ends[end];
      if (join.kind === 'free') caps.set(`${id}:${end}`, freeCap(frames.get(id) as Frame, end));
      else if (join.kind === 'tee')
        caps.set(`${id}:${end}`, teeCap(frames.get(id) as Frame, end, join, frames.get(join.hostWallId) as Frame));
    }
  }

  const byWall = new Map<Id, Opening[]>();
  for (const o of Object.values(openings)) {
    if (!frames.has(o.wallId)) continue;
    const list = byWall.get(o.wallId);
    if (list) list.push(o);
    else byWall.set(o.wallId, [o]);
  }

  const solids: Record<Id, WallSolid> = {};
  const faces: FaceSegment[] = [];
  const blockers: Blocker[] = [];
  let bounds: { min: Vec2; max: Vec2 } | null = null;
  for (const id of ids) {
    const frame = frames.get(id) as Frame;
    const ends = topology.ends[id] as { a: EndJoin; b: EndJoin };
    const clearStart = joinHalfThickness(ends.a, id, topology, frames);
    const clearEnd = Math.max(clearStart, frame.length - joinHalfThickness(ends.b, id, topology, frames));
    const solid = buildSolid(
      frame,
      caps.get(`${id}:a`) as EndCap,
      caps.get(`${id}:b`) as EndCap,
      ends.a,
      ends.b,
      clearStart,
      clearEnd,
      byWall.get(id) ?? [],
    );
    solids[id] = solid;
    for (const f of solid.faces) faces.push(f);
    for (const b of solid.blockers) blockers.push(b);
    if (solid.outline.length > 0) {
      const box = aabbOfPoints(solid.outline);
      bounds = bounds
        ? {
            min: { x: Math.min(bounds.min.x, box.min.x), y: Math.min(bounds.min.y, box.min.y) },
            max: { x: Math.max(bounds.max.x, box.max.x), y: Math.max(bounds.max.y, box.max.y) },
          }
        : box;
    }
  }
  return { topology, solids, faces, blockers, bounds };
}

/** Square cap through the endpoint. */
function freeCap(frame: Frame, end: WallEnd): EndCap {
  const s = end === 'a' ? 0 : frame.length;
  return { sLeft: s, sRight: s, nodeVertex: false };
}
