import type { Vec2 } from '@hvm/domain';
import type { Mask } from '../types';
import { pad, ringCounts } from './skeleton';

/** work px */
export interface Polyline {
  points: Vec2[];
  /**
   * Which ends are skeleton end pixels (free ends, extended by T/2 later) as opposed to junctions. Absent means
   * both ends are free (hand-built polylines).
   */
  free?: { start: boolean; end: boolean };
}

/**
 * Splits a 1-px skeleton into polylines between junction and end pixels. Coordinates are continuous raster
 * coordinates (pixel centre = index + 0.5). Junction pixels that touch each other form one junction whose position
 * is the cluster centroid, so every branch of a crossing ends at the same point. Pure cycles become closed polylines
 * (first point == last point). Isolated pixels produce nothing.
 */
export function traceSkeleton(skel: Mask): Polyline[] {
  const pd = pad(skel);
  const { p, nb, stride } = pd;
  const pointOf = (i: number): Vec2 => ({ x: (i % stride) - 1 + 0.5, y: Math.floor(i / stride) - 1 + 0.5 });

  const isNode = new Uint8Array(p.length); // 1 = end, 2 = junction
  const pixels: number[] = [];
  for (let y = 0; y < pd.height; y++) {
    for (let x = 0; x < pd.width; x++) {
      const i = (y + 1) * stride + x + 1;
      if (p[i] !== 1) continue;
      pixels.push(i);
      const { b, a } = ringCounts(p, i, nb);
      if (b <= 1) isNode[i] = 1;
      else if (a >= 3) isNode[i] = 2;
    }
  }

  const anchor = new Map<number, Vec2>();
  for (const i of pixels) {
    if (isNode[i] === 1) anchor.set(i, pointOf(i));
    else if (isNode[i] === 2 && !anchor.has(i)) {
      const members = [i];
      anchor.set(i, pointOf(i));
      for (let h = 0; h < members.length; h++) {
        for (let k = 0; k < 8; k++) {
          const q = (members[h] as number) + (nb[k] as number);
          if (isNode[q] === 2 && !anchor.has(q)) {
            anchor.set(q, pointOf(q));
            members.push(q);
          }
        }
      }
      let sx = 0;
      let sy = 0;
      for (const m of members) {
        const pt = pointOf(m);
        sx += pt.x;
        sy += pt.y;
      }
      const c = { x: sx / members.length, y: sy / members.length };
      for (const m of members) anchor.set(m, c);
    }
  }

  const visited = new Uint8Array(p.length);
  const lines: Polyline[] = [];

  /** Picks the next unvisited non-node neighbour (4-neighbours first) and marks its touching siblings visited. */
  const advance = (cur: number): number => {
    let next = -1;
    for (let k = 0; k < 8; k++) {
      const q = cur + (nb[k] as number);
      if (p[q] === 1 && !isNode[q] && !visited[q] && (next < 0 || k % 2 === 0)) next = q;
    }
    if (next >= 0) {
      for (let k = 0; k < 8; k++) {
        const q = cur + (nb[k] as number);
        if (q !== next && p[q] === 1 && !isNode[q] && !visited[q] && isAdjacent(q, next, stride)) visited[q] = 1;
      }
    }
    return next;
  };

  const walk = (from: number, first: number): void => {
    const start = anchor.get(from) as Vec2;
    const pts: Vec2[] = [start];
    let endNode = -1;
    let cur = first;
    for (;;) {
      visited[cur] = 1;
      pts.push(pointOf(cur));
      let nextNode = -1;
      for (let k = 0; k < 8 && nextNode < 0; k++) {
        const q = cur + (nb[k] as number);
        if (p[q] === 1 && isNode[q] && !(q === from && pts.length < 4)) nextNode = q;
      }
      if (nextNode >= 0) {
        const end = anchor.get(nextNode) as Vec2;
        if (end === start && pts.length < 4) return; // a wrinkle inside one junction
        pts.push(end);
        endNode = nextNode;
        break;
      }
      const next = advance(cur);
      if (next < 0) break;
      cur = next;
    }
    const free = { start: isNode[from] === 1, end: endNode < 0 || isNode[endNode] === 1 };
    if (pts.length >= 2) lines.push({ points: pts, free });
  };

  for (const n of pixels) {
    if (!isNode[n]) continue;
    for (let k = 0; k < 8; k++) {
      const m = n + (nb[k] as number);
      if (p[m] === 1 && !isNode[m] && !visited[m]) walk(n, m);
    }
  }

  for (const i of pixels) {
    if (isNode[i] || visited[i]) continue;
    const start = pointOf(i);
    const pts: Vec2[] = [start];
    visited[i] = 1;
    for (let cur = i, next = advance(cur); next >= 0; cur = next, next = advance(cur)) {
      visited[next] = 1;
      pts.push(pointOf(next));
    }
    pts.push(start);
    if (pts.length >= 4) lines.push({ points: pts, free: { start: false, end: false } });
  }
  return lines;
}

function isAdjacent(a: number, b: number, stride: number): boolean {
  const ay = Math.floor(a / stride);
  const by = Math.floor(b / stride);
  return Math.abs(ay - by) <= 1 && Math.abs(a - ay * stride - (b - by * stride)) <= 1;
}
