import type { Id, OpeningCut, Vec2, Wall, WallGeometry, WallSolid } from '@hvm/domain';
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';

/** Cutaway (R-58): every wall is drawn at most this high. */
export const CUTAWAY_HEIGHT_CM = 100;

export type Rgb = readonly [number, number, number];

export interface WallsGeometryOptions {
  /** Clamp every wall (and its sill/lintel) to this height; null = full height. */
  cutawayHeightCm: number | null;
  /** Vertex colours (linear RGB, 0..1) of the wall sides and of the top caps. */
  sideColor?: Rgb;
  topColor?: Rgb;
}

/** Sill and lintel prisms thinner than this (cm) are skipped. */
const MIN_PRISM_CM = 0.05;
/** Edges shorter than this (cm) have no meaningful normal. */
const MIN_EDGE_CM = 1e-4;

export const DEFAULT_SIDE: Rgb = [0.93, 0.92, 0.9];
export const DEFAULT_TOP: Rgb = [0.94, 0.93, 0.91];

/** A point of the plan (cm) at height h (cm). */
interface Vertex {
  x: number;
  y: number;
  h: number;
}

/** Growable triangle soup. Flat shading: every triangle owns its vertices and its normal. */
class TriangleSoup {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  /** One triangle, wound so that its geometric normal agrees with `normal` (so callers never track winding). */
  tri(a: Vertex, b: Vertex, c: Vertex, normal: readonly [number, number, number], color: Rgb): void {
    const ux = b.x - a.x;
    const uy = b.h - a.h;
    const uz = b.y - a.y;
    const vx = c.x - a.x;
    const vy = c.h - a.h;
    const vz = c.y - a.y;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-12) return; // zero-area sliver
    const order = cx * normal[0] + cy * normal[1] + cz * normal[2] < 0 ? [a, c, b] : [a, b, c];
    for (const v of order) {
      // plan (x, y) cm, height h cm  ->  three.js (x / 100, h / 100, y / 100)
      this.positions.push(v.x / 100, v.h / 100, v.y / 100);
      this.normals.push(normal[0], normal[1], normal[2]);
      this.colors.push(color[0], color[1], color[2]);
    }
  }

  /** A vertical quad over the plan edge p->q between heights h0 and h1, facing the plan unit normal `n`. */
  quad(p: Vec2, q: Vec2, h0: number, h1: number, n: Vec2, color: Rgb): void {
    const a = { x: p.x, y: p.y, h: h0 };
    const b = { x: q.x, y: q.y, h: h0 };
    const c = { x: q.x, y: q.y, h: h1 };
    const d = { x: p.x, y: p.y, h: h1 };
    this.tri(a, b, c, [n.x, 0, n.y], color);
    this.tri(a, c, d, [n.x, 0, n.y], color);
  }

  /** A horizontal polygon at height h, facing up (+1) or down (-1). */
  cap(polygon: readonly Vec2[], h: number, dir: 1 | -1, color: Rgb): void {
    if (polygon.length < 3) return;
    const contour = polygon.map((p) => new Vector2(p.x, p.y));
    for (const [i, j, k] of ShapeUtils.triangulateShape(contour, [])) {
      const a = polygon[i as number];
      const b = polygon[j as number];
      const c = polygon[k as number];
      if (a && b && c) this.tri({ ...a, h }, { ...b, h }, { ...c, h }, [0, dir, 0], color);
    }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    if (this.positions.length > 0) {
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    return g;
  }
}

/** Shoelace area in plan axes; > 0 means the outward normal of an edge direction d is (d.y, -d.x). */
function signedArea(poly: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Vec2;
    const q = poly[(i + 1) % poly.length] as Vec2;
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

/** Side quads for the edges of `poly` (all of them, or those `keep` accepts) between heights h0 and h1. */
function extrudeSides(
  soup: TriangleSoup,
  poly: readonly Vec2[],
  h0: number,
  h1: number,
  color: Rgb,
  keep: (edge: number) => boolean = () => true,
): void {
  if (h1 - h0 < MIN_PRISM_CM) return;
  const orient = signedArea(poly) >= 0 ? 1 : -1;
  for (let i = 0; i < poly.length; i++) {
    if (!keep(i)) continue;
    const p = poly[i] as Vec2;
    const q = poly[(i + 1) % poly.length] as Vec2;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < MIN_EDGE_CM) continue;
    soup.quad(p, q, h0, h1, { x: (orient * dy) / len, y: (-orient * dx) / len }, color);
  }
}

/** Plan edges are matched across walls at this resolution (cm). */
const EDGE_KEY_CM = 1e-3;
const edgeKey = (p: Vec2, q: Vec2) =>
  `${Math.round(p.x / EDGE_KEY_CM)},${Math.round(p.y / EDGE_KEY_CM)}>${Math.round(q.x / EDGE_KEY_CM)},${Math.round(q.y / EDGE_KEY_CM)}`;

/** Height (cm) of every directed piece edge; a join cap shows up as an edge and its reverse in two walls. */
function edgeHeights(items: readonly { pieces: readonly (readonly Vec2[])[]; height: number }[]): Map<string, number> {
  const heights = new Map<string, number>();
  for (const { pieces, height } of items) {
    for (const piece of pieces) {
      for (let i = 0; i < piece.length; i++) {
        heights.set(edgeKey(piece[i] as Vec2, piece[(i + 1) % piece.length] as Vec2), height);
      }
    }
  }
  return heights;
}

/**
 * Side quads of one piece. A join cap is shared with the neighbouring wall (the same edge, reversed): where both
 * walls are equally high it is inside the material and is skipped; where this wall is taller, only the part above
 * the neighbour is emitted, so walls of different heights meet without holes. Every other edge is a visible face.
 */
function addPieceSides(
  soup: TriangleSoup,
  piece: readonly Vec2[],
  height: number,
  side: Rgb,
  neighbours: ReadonlyMap<string, number>,
): void {
  const orient = signedArea(piece) >= 0 ? 1 : -1;
  for (let i = 0; i < piece.length; i++) {
    const p = piece[i] as Vec2;
    const q = piece[(i + 1) % piece.length] as Vec2;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < MIN_EDGE_CM) continue;
    const neighbour = neighbours.get(edgeKey(q, p));
    const from = neighbour === undefined ? 0 : Math.min(neighbour, height);
    if (height - from < MIN_PRISM_CM) continue;
    soup.quad(p, q, from, height, { x: (orient * dy) / len, y: (-orient * dx) / len }, side);
  }
}

/** Sill prism [0, sill] (windows) and lintel prism [top, H] of a confirmed cut. Their jamb ends lie inside the material. */
function addCutPrisms(soup: TriangleSoup, cut: OpeningCut, height: number, side: Rgb, top: Rgb): void {
  // quad = left(s0), left(s1), right(s1), right(s0): edges 0 (left face) and 2 (right face) are the visible ones.
  const longFaces = (edge: number) => edge === 0 || edge === 2;
  const sill = Math.min(cut.sillCm, height);
  if (cut.type === 'window' && sill > MIN_PRISM_CM) {
    extrudeSides(soup, cut.quad, 0, sill, side, longFaces);
    soup.cap(cut.quad, sill, 1, top);
  }
  const lintelBottom = Math.min(cut.topCm, height);
  if (height - lintelBottom > MIN_PRISM_CM) {
    extrudeSides(soup, cut.quad, lintelBottom, height, side, longFaces);
    soup.cap(cut.quad, lintelBottom, -1, side);
    soup.cap(cut.quad, height, 1, top);
  }
}

/**
 * ONE merged BufferGeometry for all walls (A§7.8). Every piece polygon is extruded from 0 to the wall height with a
 * side quad per edge and a triangulated top. Join caps get a quad only above the neighbouring wall (none when both
 * are equally high), so walls of different heights meet without holes and no coincident faces remain.
 * Confirmed openings are real holes: the pieces already stop at the cut, and the sill (windows) and lintel prisms
 * close the strip below and above it. Suggested openings are not holes. No boolean CSG.
 *
 * Plan (x, y) cm becomes three.js (x / 100, h / 100, y / 100): metres, Y up.
 */
export function buildWallsGeometry(
  geo: WallGeometry,
  walls: Readonly<Record<Id, Wall>>,
  opts: WallsGeometryOptions,
): BufferGeometry {
  const side = opts.sideColor ?? DEFAULT_SIDE;
  const top = opts.topColor ?? DEFAULT_TOP;
  const soup = new TriangleSoup();
  const items: { solid: WallSolid; height: number }[] = [];
  for (const id of Object.keys(geo.solids).sort()) {
    const solid = geo.solids[id];
    const wall = walls[id];
    if (!solid || !wall || solid.degenerate) continue;
    const height = opts.cutawayHeightCm === null ? wall.heightCm : Math.min(wall.heightCm, opts.cutawayHeightCm);
    items.push({ solid, height });
  }
  const neighbours = edgeHeights(items.map(({ solid, height }) => ({ pieces: solid.pieces, height })));
  for (const { solid, height } of items) {
    for (const piece of solid.pieces) {
      addPieceSides(soup, piece, height, side, neighbours);
      soup.cap(piece, height, 1, top);
    }
    for (const cut of solid.cuts) {
      if (cut.status === 'confirmed') addCutPrisms(soup, cut, height, side, top);
    }
  }
  return soup.build();
}
