import { MIN_WALL_LENGTH_CM } from '../model/limits';
import type { Id, Vec2, Wall } from '../model/types';
import { JOIN_TOLERANCE_CM } from './constants';

export type WallEnd = 'a' | 'b';
export interface EndRef {
  wallId: Id;
  end: WallEnd;
}
export type TeeJoin = Extract<EndJoin, { kind: 'tee' }>;
export type EndJoin =
  | { kind: 'free' }
  | { kind: 'node'; nodeId: string } // L/X: >= 2 endpoints coincide (<= 0.5 cm)
  | {
      kind: 'tee';
      hostWallId: Id;
      sOnHostCm: number; // endpoint on host centre-line interior (<= 0.5 cm)
      approach: 'left' | 'right'; // which side of the host the wall comes from
    };
export interface WallNode {
  id: string;
  point: Vec2;
  members: EndRef[];
} // members.length >= 2; point = coordinates of the first member (members sorted by wallId, then end)
export interface WallTopology {
  nodes: Record<string, WallNode>;
  ends: Record<Id, { a: EndJoin; b: EndJoin }>;
  teesOnHost: Record<Id, EndRef[]>; // host wallId -> attached endpoints
}

const FREE: EndJoin = { kind: 'free' };

/** A wall the geometry contract handles: finite coordinates and at least MIN_WALL_LENGTH_CM long. */
export function isUsableWall(w: Wall): boolean {
  const { a, b } = w;
  if (!(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(b.x) && Number.isFinite(b.y))) return false;
  return Math.hypot(b.x - a.x, b.y - a.y) >= MIN_WALL_LENGTH_CM;
}

/** Ids of usable walls in ascending order: the deterministic iteration order of the whole contract. */
export function usableWallIds(walls: Record<Id, Wall>): Id[] {
  const ids: Id[] = [];
  for (const id of Object.keys(walls)) if (isUsableWall(walls[id] as Wall)) ids.push(id);
  return ids.sort();
}

/** One wall endpoint: which wall end, where it is, and its position in the sweep list. */
export interface EndPoint {
  ref: EndRef;
  p: Vec2;
  index: number;
}

export function buildTopology(walls: Record<Id, Wall>): WallTopology {
  const ids = usableWallIds(walls);
  const points: EndPoint[] = [];
  for (const id of ids) {
    const w = walls[id] as Wall;
    points.push({ ref: { wallId: id, end: 'a' }, p: w.a, index: points.length });
    points.push({ ref: { wallId: id, end: 'b' }, p: w.b, index: points.length });
  }

  // Union-find over endpoints within the join tolerance (sweep over x keeps this near-linear).
  const parent = points.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    let c = i;
    while (parent[c] !== r) {
      const n = parent[c] as number;
      parent[c] = r;
      c = n;
    }
    return r;
  };
  const byX = [...points].sort((p, q) => p.p.x - q.p.x);
  for (let i = 0; i < byX.length; i++) {
    const pi = byX[i] as EndPoint;
    for (let j = i + 1; j < byX.length; j++) {
      const pj = byX[j] as EndPoint;
      if (pj.p.x - pi.p.x > JOIN_TOLERANCE_CM) break;
      if (Math.hypot(pj.p.x - pi.p.x, pj.p.y - pi.p.y) <= JOIN_TOLERANCE_CM) {
        const ri = find(pi.index);
        const rj = find(pj.index);
        if (ri !== rj) parent[ri] = rj;
      }
    }
  }
  const clusters = new Map<number, EndPoint[]>();
  for (const pt of points) {
    const r = find(pt.index);
    const list = clusters.get(r);
    if (list) list.push(pt);
    else clusters.set(r, [pt]);
  }

  const topology: WallTopology = { nodes: {}, ends: {}, teesOnHost: {} };
  for (const id of ids) topology.ends[id] = { a: FREE, b: FREE };

  const singles: EndPoint[] = [];
  for (const members of clusters.values()) {
    const only = members[0] as EndPoint;
    if (members.length === 1) {
      singles.push(only);
      continue;
    }
    members.sort((p, q) =>
      p.ref.wallId < q.ref.wallId ? -1 : p.ref.wallId > q.ref.wallId ? 1 : p.ref.end < q.ref.end ? -1 : 1,
    );
    const first = members[0] as EndPoint;
    const nodeId = `${first.ref.wallId}:${first.ref.end}`;
    topology.nodes[nodeId] = {
      id: nodeId,
      point: { x: first.p.x, y: first.p.y },
      members: members.map((m) => ({ ...m.ref })),
    };
    for (const m of members)
      (topology.ends[m.ref.wallId] as { a: EndJoin; b: EndJoin })[m.ref.end] = { kind: 'node', nodeId };
  }

  for (const s of singles.sort((p, q) => p.index - q.index)) {
    const tee = findTee(walls, ids, s);
    if (!tee) continue;
    (topology.ends[s.ref.wallId] as { a: EndJoin; b: EndJoin })[s.ref.end] = tee;
    const list = topology.teesOnHost[tee.hostWallId];
    if (list) list.push({ ...s.ref });
    else topology.teesOnHost[tee.hostWallId] = [{ ...s.ref }];
  }
  return topology;
}

/** Closest host (ties: lowest id) whose centre-line interior lies within the tolerance of the endpoint. */
export function findTee(walls: Record<Id, Wall>, ids: readonly Id[], e: EndPoint): TeeJoin | null {
  let best: { id: Id; dist: number; s: number } | null = null;
  for (const id of ids) {
    if (id === e.ref.wallId) continue;
    const w = walls[id] as Wall;
    if (
      e.p.x < Math.min(w.a.x, w.b.x) - JOIN_TOLERANCE_CM ||
      e.p.x > Math.max(w.a.x, w.b.x) + JOIN_TOLERANCE_CM ||
      e.p.y < Math.min(w.a.y, w.b.y) - JOIN_TOLERANCE_CM ||
      e.p.y > Math.max(w.a.y, w.b.y) + JOIN_TOLERANCE_CM
    )
      continue;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = dy / length;
    const rx = e.p.x - w.a.x;
    const ry = e.p.y - w.a.y;
    const s = rx * ux + ry * uy;
    if (!(s > JOIN_TOLERANCE_CM && s < length - JOIN_TOLERANCE_CM)) continue;
    const dist = Math.abs(rx * uy - ry * ux);
    if (dist > JOIN_TOLERANCE_CM) continue;
    if (!best || dist < best.dist) best = { id, dist, s };
  }
  if (!best) return null;
  const host = walls[best.id] as Wall;
  const own = walls[e.ref.wallId] as Wall;
  const other = e.ref.end === 'a' ? own.b : own.a;
  const hx = host.b.x - host.a.x;
  const hy = host.b.y - host.a.y;
  // left normal of the host is (hy, -hx)
  const side = (other.x - e.p.x) * hy - (other.y - e.p.y) * hx;
  return { kind: 'tee', hostWallId: best.id, sOnHostCm: best.s, approach: side >= 0 ? 'left' : 'right' };
}
