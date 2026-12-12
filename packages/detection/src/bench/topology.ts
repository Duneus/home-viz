import { JOIN_TOLERANCE_CM, type Vec2 } from '@hvm/domain';
import { addv, dist, distToSegment, length, mul, projectClamped, type Seg, unit } from './geom';

/**
 * Junctions of a wall set, with the same rules as the domain topology (A§4.4 / §2.1a): wall ends within
 * JOIN_TOLERANCE_CM of each other form a node; an end within the tolerance of another wall's interior is a tee.
 *
 * SEAM: this mirrors `buildTopology` of @hvm/domain, which WP-01 delivers after this package. Once it lands, this
 * file can become a thin adapter over it; the metrics only use `Junction`.
 */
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

interface End {
  wall: number;
  end: 'a' | 'b';
  p: Vec2;
}

export function junctionsOf(walls: readonly Seg[], tol: number = JOIN_TOLERANCE_CM): Junction[] {
  const ends: End[] = [];
  walls.forEach((w, i) => {
    ends.push({ wall: i, end: 'a', p: w.a }, { wall: i, end: 'b', p: w.b });
  });
  // cluster ends within tol (single linkage; walls are few, ends are bucketed by a coarse grid)
  const cell = Math.max(1, tol * 4);
  const grid = new Map<string, number[]>();
  const key = (p: Vec2, dx: number, dy: number): string =>
    `${Math.floor(p.x / cell) + dx},${Math.floor(p.y / cell) + dy}`;
  ends.forEach((e, i) => {
    const k = key(e.p, 0, 0);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  });
  const parent = ends.map((_, i) => i);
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
  ends.forEach((e, i) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of grid.get(key(e.p, dx, dy)) ?? []) {
          if (j > i && dist(e.p, (ends[j] as End).p) <= tol) parent[find(j)] = find(i);
        }
      }
    }
  });
  const clusters = new Map<number, End[]>();
  ends.forEach((e, i) => {
    const r = find(i);
    const list = clusters.get(r);
    if (list) list.push(e);
    else clusters.set(r, [e]);
  });

  const out: Junction[] = [];
  for (const members of clusters.values()) {
    const first = members[0] as End;
    const hosts: number[] = [];
    walls.forEach((w, i) => {
      if (members.some((m) => m.wall === i)) return;
      const t = projectClamped(w, first.p);
      if (t > tol && t < length(w) - tol && distToSegment(w, first.p) <= tol) hosts.push(i);
    });
    if (members.length < 2 && hosts.length === 0) continue;
    const arms: Arm[] = members.map((m) => {
      const w = walls[m.wall] as Seg;
      const d = unit(w);
      return { wall: m.wall, dir: m.end === 'a' ? d : mul(d, -1) };
    });
    for (const h of hosts) {
      const d = unit(walls[h] as Seg);
      arms.push({ wall: h, dir: d }, { wall: h, dir: mul(d, -1) });
    }
    out.push({
      kind: members.length >= 2 ? 'node' : 'tee',
      point: first.p,
      walls: [...new Set([...members.map((m) => m.wall), ...hosts])],
      arms,
    });
  }
  return out;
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
