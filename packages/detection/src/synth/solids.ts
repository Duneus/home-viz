import { JOIN_TOLERANCE_CM, type Vec2 } from '@hvm/domain';
import { addv, dist, mul, unit } from '../bench/geom';
import { junctionsOf } from '../bench/topology';
import type { LayoutOpening, LayoutWall } from './layout';

/**
 * SEAM: what the generator rasterizes for the walls (A§5.5 `drawWalls`). Until WP-01 delivers
 * `computeWallGeometry`, every wall is a plain rectangle along its centre-line; an end that is joined to another
 * wall is extended by half its thickness so corners fill in. When the domain solids land, only `wallSolids` and
 * `openingGaps` have to switch to the domain's solid polygons and cut pieces; `drawWalls` and everything after it
 * stay as they are.
 */
export interface WallSolid {
  wall: number;
  poly: Vec2[]; // cm
  /** drawn in the light tone of the `light-fill` variant */
  light: boolean;
}

export function wallSolids(walls: readonly LayoutWall[]): WallSolid[] {
  const joined = new Set<string>();
  for (const j of junctionsOf(walls)) {
    for (const i of j.walls) {
      const w = walls[i] as LayoutWall;
      if (dist(w.a, j.point) <= JOIN_TOLERANCE_CM) joined.add(`${i}:a`);
      if (dist(w.b, j.point) <= JOIN_TOLERANCE_CM) joined.add(`${i}:b`);
    }
  }
  return walls.map((w, i) => {
    const u = unit(w);
    const h = w.thicknessCm / 2;
    const n = { x: -u.y * h, y: u.x * h };
    const a = joined.has(`${i}:a`) ? addv(w.a, mul(u, -h)) : w.a;
    const b = joined.has(`${i}:b`) ? addv(w.b, mul(u, h)) : w.b;
    return {
      wall: i,
      poly: [addv(a, n), addv(b, n), addv(b, mul(n, -1)), addv(a, mul(n, -1))],
      light: w.kind === 'interior',
    };
  });
}

/** Rectangles (cm) to cut out of the wall band for every door, window and passage. */
export function openingGaps(walls: readonly LayoutWall[], openings: readonly LayoutOpening[]): Vec2[][] {
  return openings.map((o) => {
    const w = walls[o.wall] as LayoutWall;
    const u = unit(w);
    const h = w.thicknessCm / 2 + 3;
    const n = { x: -u.y * h, y: u.x * h };
    const c = addv(w.a, mul(u, o.offsetCm));
    const s = addv(c, mul(u, -o.widthCm / 2));
    const e = addv(c, mul(u, o.widthCm / 2));
    return [addv(s, n), addv(e, n), addv(e, mul(n, -1)), addv(s, mul(n, -1))];
  });
}
