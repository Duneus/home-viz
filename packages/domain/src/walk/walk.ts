import { closestPointOnSegment } from '../geom/segment';
import type { Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

export interface BlockingSegment {
  p: Vec2;
  q: Vec2;
}

/**
 * Wall faces that stop a walker (R-57): every face except those along a confirmed door or passage cut (above-door
 * faces are overhead). Window faces block. Door and passage jambs are added as segments so a walker cannot step
 * sideways into the wall thickness beside the opening.
 */
export function walkBlockingSegments(geo: WallGeometry): BlockingSegment[] {
  const passable = new Set<string>();
  const out: BlockingSegment[] = [];
  for (const solid of Object.values(geo.solids)) {
    for (const cut of solid.cuts) {
      if (cut.status !== 'confirmed' || cut.type === 'window') continue;
      passable.add(cut.openingId);
      const [l0, l1, r1, r0] = cut.quad;
      out.push({ p: l0, q: r0 }, { p: l1, q: r1 });
    }
  }
  for (const f of geo.faces) {
    if (f.openingId !== null && passable.has(f.openingId)) continue;
    out.push({ p: f.p, q: f.q });
  }
  return out;
}

/** Substeps never move farther than this fraction of the radius, so a long step cannot tunnel through a wall. */
const SUBSTEP_RADIUS_FRACTION = 0.5;
const MAX_SUBSTEPS = 256;
const RESOLVE_PASSES = 6;
const EPS = 1e-9;

/**
 * Moves a circle of `radiusCm` from `pos` by `delta` and slides it along the segments: after each substep the
 * circle is pushed out of every segment it overlaps, which removes the normal component and keeps the tangential
 * one. Returns the new centre; it is at least `radiusCm` from every segment (up to corner convergence).
 */
export function walkStep(pos: Vec2, delta: Vec2, radiusCm: number, segs: readonly BlockingSegment[]): Vec2 {
  const distance = Math.hypot(delta.x, delta.y);
  const steps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(distance / (radiusCm * SUBSTEP_RADIUS_FRACTION))));
  let x = pos.x;
  let y = pos.y;
  for (let s = 0; s < steps; s++) {
    x += delta.x / steps;
    y += delta.y / steps;
    for (let pass = 0; pass < RESOLVE_PASSES; pass++) {
      let moved = false;
      for (const seg of segs) {
        const c = closestPointOnSegment(seg, { x, y });
        const dx = x - c.x;
        const dy = y - c.y;
        const d = Math.hypot(dx, dy);
        if (d >= radiusCm - EPS) continue;
        moved = true;
        if (d > EPS) {
          x = c.x + (dx / d) * radiusCm;
          y = c.y + (dy / d) * radiusCm;
        } else {
          // Centre exactly on the segment: leave on the side the walker came from.
          const sx = seg.q.x - seg.p.x;
          const sy = seg.q.y - seg.p.y;
          const l = Math.hypot(sx, sy) || 1;
          let nx = -sy / l;
          let ny = sx / l;
          if (nx * (pos.x - c.x) + ny * (pos.y - c.y) < 0) {
            nx = -nx;
            ny = -ny;
          }
          x = c.x + nx * radiusCm;
          y = c.y + ny * radiusCm;
        }
      }
      if (!moved) break;
    }
  }
  return { x, y };
}
