import type { Id, Wall } from '../model/types';
import { JOIN_TOLERANCE_CM } from './constants';
import type { WallGeometry } from './geometry';
import { type EndPoint, findTee, isUsableWall, usableWallIds } from './topology';

export interface ClearSpan {
  startCm: number;
  endCm: number;
}

const EMPTY_SPAN: ClearSpan = { startCm: 0, endCm: 0 };

/** Clear span of a wall of a computed geometry; empty for walls the geometry skipped (shorter than 1 cm). */
export function clearSpan(geo: WallGeometry, wallId: Id): ClearSpan {
  const solid = geo.solids[wallId];
  return solid ? { startCm: solid.clearStartCm, endCm: solid.clearEndCm } : { ...EMPTY_SPAN };
}

/** Local variant for ops on drafts: looks only at walls joined/hosting at this wall's ends. Same result as clearSpan. */
export function clearSpanOf(walls: Record<Id, Wall>, wallId: Id): ClearSpan {
  const wall = walls[wallId];
  if (!wall || !isUsableWall(wall)) return { ...EMPTY_SPAN };
  const ids = usableWallIds(walls);
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const startCm = endHalfThickness(walls, ids, wallId, 'a');
  const endCm = Math.max(startCm, length - endHalfThickness(walls, ids, wallId, 'b'));
  return { startCm, endCm };
}

/** Same rule as the full topology: the connected cluster of endpoints within tolerance is a node, else a tee, else free. */
function endHalfThickness(walls: Record<Id, Wall>, ids: readonly Id[], wallId: Id, end: 'a' | 'b'): number {
  const own = walls[wallId] as Wall;
  const origin: EndPoint = { ref: { wallId, end }, p: end === 'a' ? own.a : own.b, index: -1 };
  const cluster: EndPoint[] = [origin];
  const rest: EndPoint[] = [];
  for (const id of ids) {
    const w = walls[id] as Wall;
    for (const e of ['a', 'b'] as const) {
      if (id === wallId && e === end) continue;
      rest.push({ ref: { wallId: id, end: e }, p: e === 'a' ? w.a : w.b, index: rest.length });
    }
  }
  for (let grown = true; grown; ) {
    grown = false;
    for (let i = rest.length - 1; i >= 0; i--) {
      const cand = rest[i] as EndPoint;
      if (cluster.some((c) => Math.hypot(c.p.x - cand.p.x, c.p.y - cand.p.y) <= JOIN_TOLERANCE_CM)) {
        cluster.push(cand);
        rest.splice(i, 1);
        grown = true;
      }
    }
  }
  if (cluster.length > 1) {
    let max = 0;
    for (const c of cluster) {
      if (c.ref.wallId === wallId) continue;
      max = Math.max(max, (walls[c.ref.wallId] as Wall).thicknessCm / 2);
    }
    return max;
  }
  const tee = findTee(walls, ids, origin);
  return tee ? (walls[tee.hostWallId] as Wall).thicknessCm / 2 : 0;
}
