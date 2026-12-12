import {
  buildTopology,
  type EndRef,
  JOIN_TOLERANCE_CM,
  MIN_WALL_LENGTH_CM,
  type Vec2,
  type Wall,
} from '@hvm/domain';
import { addv, distToSegment, length, mul, projectClamped, type Seg, unit } from './geom';

export interface Arm {
  wall: number;
  /** unit direction pointing away from the junction along the wall */
  dir: Vec2;
}
export interface Junction {
  kind: 'node' | 'tee';
  point: Vec2;
  /** every wall taking part: ends that coincide and walls whose interior hosts a tee */
  walls: number[];
  arms: Arm[];
}

const nodeIdx = (id: string): number => Number(id.slice(1));

/**
 * Junctions of a wall set, built on the domain topology (`buildTopology`, A§4.4 / §2.1a): endpoints within
 * JOIN_TOLERANCE_CM of each other form a node, an endpoint within it of another wall's interior is a tee. On top of
 * that every wall whose interior hosts a node's point takes part as a host, so an X of two stems on one through-wall
 * counts all its corners. Walls shorter than the domain minimum are not part of the topology. Junctions come in the
 * order of their first end (wall index, then a before b); `walls` indices are positions in the input array.
 */
export function junctionsOf(walls: readonly Seg[]): Junction[] {
  const rec: Record<string, Wall> = {};
  walls.forEach((w, i) => {
    rec[`w${i}`] = {
      id: `w${i}`,
      a: w.a,
      b: w.b,
      thicknessCm: 10,
      heightCm: 250,
      source: 'manual',
      confidence: null,
      detectionRunId: null,
    };
  });
  const topo = buildTopology(rec);
  const endKey = (r: EndRef): number => nodeIdx(r.wallId) * 2 + (r.end === 'a' ? 0 : 1);
  const groups: Array<{ members: EndRef[]; point: Vec2 }> = [];
  for (const n of Object.values(topo.nodes)) groups.push({ members: n.members, point: n.point });
  for (const [id, join] of Object.entries(topo.ends)) {
    for (const end of ['a', 'b'] as const) {
      if (join[end].kind === 'tee') {
        const w = rec[id] as Wall;
        groups.push({ members: [{ wallId: id, end }], point: w[end] });
      }
    }
  }
  const tol = JOIN_TOLERANCE_CM;
  const out: Array<{ order: number; j: Junction }> = [];
  for (const g of groups) {
    const members = g.members.slice().sort((p, q) => endKey(p) - endKey(q));
    const first = members[0] as EndRef;
    const point = members.length > 1 || first ? (rec[first.wallId] as Wall)[first.end] : g.point;
    const memberWalls = new Set(members.map((m) => nodeIdx(m.wallId)));
    const hosts: number[] = [];
    walls.forEach((w, i) => {
      if (memberWalls.has(i) || length(w) < MIN_WALL_LENGTH_CM) return;
      const t = projectClamped(w, point);
      if (t > tol && t < length(w) - tol && distToSegment(w, point) <= tol) hosts.push(i);
    });
    if (members.length < 2 && hosts.length === 0) continue;
    const arms: Arm[] = members.map((m) => {
      const w = walls[nodeIdx(m.wallId)] as Seg;
      const d = unit(w);
      return { wall: nodeIdx(m.wallId), dir: m.end === 'a' ? d : mul(d, -1) };
    });
    for (const h of hosts) {
      const d = unit(walls[h] as Seg);
      arms.push({ wall: h, dir: d }, { wall: h, dir: mul(d, -1) });
    }
    out.push({
      order: endKey(first),
      j: {
        kind: members.length >= 2 ? 'node' : 'tee',
        point,
        walls: [...new Set([...members.map((m) => nodeIdx(m.wallId)), ...hosts])],
        arms,
      },
    });
  }
  return out.sort((p, q) => p.order - q.order).map((e) => e.j);
}

const MIN_CORNER_DEG = 30;
const MAX_CORNER_DEG = 175; // 180 = collinear continuation

/**
 * Corners of a junction: each angularly adjacent pair of arms whose gap is in [30 deg, 175 deg]. An L has 1, a tee 2
 * (the host's two arms are collinear), an X node of four walls 4, a collinear continuation 0.
 */
export function cornersOf(j: Junction): Array<[Arm, Arm]> {
  const arms = j.arms.map((a) => ({ arm: a, ang: Math.atan2(a.dir.y, a.dir.x) })).sort((p, q) => p.ang - q.ang);
  const res: Array<[Arm, Arm]> = [];
  for (let i = 0; i < arms.length; i++) {
    const p = arms[i] as (typeof arms)[number];
    const q = arms[(i + 1) % arms.length] as (typeof arms)[number];
    let gap = ((q.ang - p.ang) * 180) / Math.PI;
    if (gap <= 0) gap += 360;
    if (gap >= MIN_CORNER_DEG && gap <= MAX_CORNER_DEG) res.push([p.arm, q.arm]);
  }
  return res;
}

/** Point on a wall `t` cm from its `a`. */
export function pointAt(s: Seg, t: number): Vec2 {
  return addv(s.a, mul(unit(s), t));
}
