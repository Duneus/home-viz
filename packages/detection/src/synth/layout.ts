import type { OpeningType, Vec2 } from '@hvm/domain';
import { addv, dist, length, mul, type Seg, unit } from '../bench/geom';
import { junctionsOf } from '../bench/topology';
import { type Rng, shuffle } from './rng';

/** Apartment wall graphs (cm). Pure data: nothing here knows about pixels. */

export interface LRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export type LayoutWallKind = 'exterior' | 'interior' | 'chamfer';
export interface LayoutWall extends Seg {
  thicknessCm: number;
  kind: LayoutWallKind;
  /** unit normal pointing out of the building (exterior walls only) */
  outward: Vec2 | null;
}
export interface LayoutOpening {
  wall: number;
  /** centre, cm from the wall's `a` */
  offsetCm: number;
  widthCm: number;
  type: OpeningType;
  /** which end the door leaf is hinged at, and which side of the wall (+1 = left normal (d.y, -d.x)) it opens to */
  hinge: 'start' | 'end';
  swing: 1 | -1;
}
export interface Shaded {
  rect: LRect;
  kind: 'room' | 'balcony';
}
export interface Layout {
  walls: LayoutWall[];
  openings: LayoutOpening[];
  rooms: LRect[];
  bounds: LRect;
  shaded: Shaded[];
}

export interface LayoutParams {
  /** area available for the building(s) */
  area: LRect;
  exteriorCm: number;
  interiorCm: number;
  /** add shaded floor areas (bathrooms, balcony) touching the walls */
  shaded: boolean;
  /** regions the balcony must avoid (title block, whole canvas minus a safety margin) */
  keepOut: LRect[];
  canvas: LRect;
}

const UNIT_MAX_W = 1500;
const UNIT_MAX_H = 1100;
const MIN_ROOM_CM = 240;
const MIN_CUT_SPACING_CM = 100;
const snap = (v: number, step = 10): number => Math.round(v / step) * step;

export function generateLayout(rng: Rng, p: LayoutParams): Layout {
  const bw = p.area.x1 - p.area.x0;
  const bh = p.area.y1 - p.area.y0;
  const nx = Math.max(1, Math.ceil(bw / UNIT_MAX_W));
  const ny = Math.max(1, Math.ceil(bh / UNIT_MAX_H));
  const xs = Array.from({ length: nx + 1 }, (_, i) => snap(p.area.x0 + (bw * i) / nx));
  const ys = Array.from({ length: ny + 1 }, (_, i) => snap(p.area.y0 + (bh * i) / ny));
  const cutsX = new Set(xs);
  const cutsY = new Set(ys);

  let leaves: LRect[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      leaves.push(
        ...splitRoom(
          { x0: xs[i] as number, y0: ys[j] as number, x1: xs[i + 1] as number, y1: ys[j + 1] as number },
          rng,
          cutsX,
          cutsY,
        ),
      );
    }
  }
  const bounds: LRect = { x0: xs[0] as number, y0: ys[0] as number, x1: xs[nx] as number, y1: ys[ny] as number };
  if (nx === 1 && ny === 1 && rng.chance(0.4)) leaves = carveL(leaves, bounds, rng);

  const walls = wallsFromLeaves(leaves, p, rng);
  addChamfers(walls, leaves, rng, p.interiorCm);
  const openings = placeOpenings(walls, rng);
  const shaded = p.shaded ? placeShaded(leaves, walls, rng, p) : [];
  return { walls, openings, rooms: leaves, bounds, shaded };
}

function splitRoom(r: LRect, rng: Rng, cutsX: Set<number>, cutsY: Set<number>): LRect[] {
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  const maxArea = rng.range(120000, 280000);
  const canX = w >= 2 * MIN_ROOM_CM;
  const canY = h >= 2 * MIN_ROOM_CM;
  if ((w * h <= maxArea && rng.chance(0.85)) || (!canX && !canY)) return [r];
  const vertical = canX && (!canY || w / h > 1.25 || (w / h > 0.8 && rng.chance(0.5)));
  const cuts = vertical ? cutsX : cutsY;
  const lo = vertical ? r.x0 : r.y0;
  const hi = vertical ? r.x1 : r.y1;
  for (let attempt = 0; attempt < 10; attempt++) {
    const pos = snap(lo + (hi - lo) * rng.range(0.35, 0.65));
    if (pos - lo < MIN_ROOM_CM || hi - pos < MIN_ROOM_CM) continue;
    if ([...cuts].some((c) => Math.abs(c - pos) < MIN_CUT_SPACING_CM)) continue;
    cuts.add(pos);
    const [a, b] = vertical
      ? [
          { ...r, x1: pos },
          { ...r, x0: pos },
        ]
      : [
          { ...r, y1: pos },
          { ...r, y0: pos },
        ];
    return [...splitRoom(a, rng, cutsX, cutsY), ...splitRoom(b, rng, cutsX, cutsY)];
  }
  return [r];
}

/** Removes one big leaf that touches a building corner, which makes the outline L-shaped. */
function carveL(leaves: LRect[], b: LRect, rng: Rng): LRect[] {
  const corner = (l: LRect): boolean => (l.x0 === b.x0 || l.x1 === b.x1) && (l.y0 === b.y0 || l.y1 === b.y1);
  const cands = leaves.filter((l) => corner(l) && Math.min(l.x1 - l.x0, l.y1 - l.y0) >= 300);
  if (leaves.length < 4 || cands.length === 0) return leaves;
  const drop = rng.pick(cands);
  return leaves.filter((l) => l !== drop);
}

interface Elem {
  horizontal: boolean;
  fixed: number;
  lo: number;
  hi: number;
  owners: number;
  outward: Vec2;
}

function wallsFromLeaves(leaves: LRect[], p: LayoutParams, rng: Rng): LayoutWall[] {
  const xsAll = [...new Set(leaves.flatMap((l) => [l.x0, l.x1]))].sort((a, b) => a - b);
  const ysAll = [...new Set(leaves.flatMap((l) => [l.y0, l.y1]))].sort((a, b) => a - b);
  const elems = new Map<string, Elem>();
  const add = (horizontal: boolean, fixed: number, lo: number, hi: number, outward: Vec2): void => {
    const key = `${horizontal ? 'h' : 'v'},${fixed},${lo},${hi}`;
    const e = elems.get(key);
    if (e) e.owners++;
    else elems.set(key, { horizontal, fixed, lo, hi, owners: 1, outward });
  };
  for (const l of leaves) {
    const cutsH = xsAll.filter((x) => x > l.x0 && x < l.x1);
    const hs = [l.x0, ...cutsH, l.x1];
    const cutsV = ysAll.filter((y) => y > l.y0 && y < l.y1);
    const vs = [l.y0, ...cutsV, l.y1];
    for (let i = 0; i + 1 < hs.length; i++) {
      add(true, l.y0, hs[i] as number, hs[i + 1] as number, { x: 0, y: -1 });
      add(true, l.y1, hs[i] as number, hs[i + 1] as number, { x: 0, y: 1 });
    }
    for (let i = 0; i + 1 < vs.length; i++) {
      add(false, l.x0, vs[i] as number, vs[i + 1] as number, { x: -1, y: 0 });
      add(false, l.x1, vs[i] as number, vs[i + 1] as number, { x: 1, y: 0 });
    }
  }
  const pointKey = (e: Elem, end: 'lo' | 'hi'): string =>
    e.horizontal ? `${e[end]},${e.fixed}` : `${e.fixed},${e[end]}`;
  const degree = new Map<string, number>();
  for (const e of elems.values())
    for (const end of ['lo', 'hi'] as const) degree.set(pointKey(e, end), (degree.get(pointKey(e, end)) ?? 0) + 1);

  const all = [...elems.values()];
  const walls: LayoutWall[] = [];
  for (const horizontal of [true, false]) {
    const lines = new Map<number, Elem[]>();
    for (const e of all.filter((x) => x.horizontal === horizontal))
      lines.set(e.fixed, [...(lines.get(e.fixed) ?? []), e]);
    for (const list of lines.values()) {
      list.sort((a, b) => a.lo - b.lo);
      let run: Elem[] = [];
      const flush = (): void => {
        if (run.length === 0) return;
        const first = run[0] as Elem;
        const last = run[run.length - 1] as Elem;
        const exterior = first.owners === 1;
        const lo = first.lo;
        const hi = last.hi;
        const a = horizontal ? { x: lo, y: first.fixed } : { x: first.fixed, y: lo };
        const b = horizontal ? { x: hi, y: first.fixed } : { x: first.fixed, y: hi };
        const flip = rng.chance(0.5);
        walls.push({
          a: flip ? b : a,
          b: flip ? a : b,
          thicknessCm: exterior ? p.exteriorCm : p.interiorCm,
          kind: exterior ? 'exterior' : 'interior',
          outward: exterior ? first.outward : null,
        });
        run = [];
      };
      for (const e of list) {
        const prev = run[run.length - 1];
        if (prev) {
          const joinable =
            prev.hi === e.lo && (prev.owners === 1) === (e.owners === 1) && (degree.get(pointKey(e, 'lo')) ?? 0) <= 3;
          if (!joinable) flush();
        }
        run.push(e);
      }
      flush();
    }
  }
  return walls;
}

/** 0-2 diagonal walls cutting off a convex building corner (a 45 degree closet). */
function addChamfers(walls: LayoutWall[], leaves: LRect[], rng: Rng, thicknessCm: number): void {
  const count = rng.pick([0, 1, 1, 2]);
  if (count === 0) return;
  const inside = (pt: Vec2): boolean => leaves.some((l) => pt.x > l.x0 && pt.x < l.x1 && pt.y > l.y0 && pt.y < l.y1);
  const nodes = junctionsOf(walls).filter(
    (j) =>
      j.kind === 'node' && j.walls.length === 2 && j.walls.every((w) => (walls[w] as LayoutWall).kind === 'exterior'),
  );
  let made = 0;
  for (const j of nodes) {
    if (made >= count) break;
    const [i1, i2] = j.walls as [number, number];
    const w1 = walls[i1] as LayoutWall;
    const w2 = walls[i2] as LayoutWall;
    const d1 = j.arms.find((a) => a.wall === i1)?.dir as Vec2;
    const d2 = j.arms.find((a) => a.wall === i2)?.dir as Vec2;
    if (Math.abs(d1.x * d2.x + d1.y * d2.y) > 0.1) continue;
    if (!inside(addv(j.point, mul(addv(d1, d2), 5)))) continue; // concave corner
    // keep clear of other junctions along both walls
    const near = junctionsOf(walls).some(
      (o) =>
        dist(o.point, j.point) > 1 && (o.walls.includes(i1) || o.walls.includes(i2)) && dist(o.point, j.point) < 260,
    );
    if (near || Math.min(length(w1), length(w2)) < 300) continue;
    const d = snap(rng.range(80, 160));
    const q1 = addv(j.point, mul(d1, d));
    const q2 = addv(j.point, mul(d2, d));
    walls.push({ a: q1, b: q2, thicknessCm, kind: 'chamfer', outward: null });
    made++;
  }
}

interface Stop {
  at: number;
  /** half thickness of whatever the wall meets there */
  half: number;
}

function placeOpenings(walls: LayoutWall[], rng: Rng): LayoutOpening[] {
  const stops: Stop[][] = walls.map((w) => [
    { at: 0, half: w.thicknessCm / 2 },
    { at: length(w), half: w.thicknessCm / 2 },
  ]);
  for (const j of junctionsOf(walls)) {
    const half =
      Math.max(...j.walls.map((i) => (walls[i] as LayoutWall).thicknessCm)) *
      (j.arms.some((a) => (walls[a.wall] as LayoutWall).kind === 'chamfer') ? 0.8 : 0.5);
    for (const i of j.walls) {
      const w = walls[i] as LayoutWall;
      const u = unit(w);
      const at = (j.point.x - w.a.x) * u.x + (j.point.y - w.a.y) * u.y;
      const list = stops[i] as Stop[];
      const existing = list.find((s) => Math.abs(s.at - at) < 1);
      if (existing) existing.half = Math.max(existing.half, half);
      else list.push({ at, half });
    }
  }
  const out: LayoutOpening[] = [];
  const entranceWall = pickEntrance(walls, rng);
  walls.forEach((w, wi) => {
    if (w.kind === 'chamfer') return;
    const list = (stops[wi] as Stop[]).sort((a, b) => a.at - b.at);
    for (let k = 0; k + 1 < list.length; k++) {
      const lo = (list[k] as Stop).at + (list[k] as Stop).half + 20;
      const hi = (list[k + 1] as Stop).at - (list[k + 1] as Stop).half - 20;
      const free = hi - lo;
      let type: OpeningType | null = null;
      let width = 0;
      if (w.kind === 'exterior') {
        if (wi === entranceWall && out.every((o) => o.wall !== wi || o.type !== 'door') && free >= 110) {
          type = 'door';
          width = rng.pick([90, 95, 100]);
        } else if (free >= 200 && rng.chance(0.75)) {
          type = 'window';
          width = Math.min(rng.pick([100, 120, 140, 160, 180]), snap(free - 60, 5));
        }
      } else if (free >= 120) {
        if (rng.chance(0.7)) {
          type = 'door';
          width = rng.pick([75, 80, 85, 90, 100]);
        } else if (rng.chance(0.3)) {
          type = 'passage';
          width = Math.min(rng.pick([90, 110, 130]), snap(free - 40, 5));
        }
      }
      if (!type || width < 60 || width > free) continue;
      let centre = rng.range(lo + width / 2, hi - width / 2);
      // About 30 % of the doors sit snug against a junction: the jamb 0-15 cm from the perpendicular wall's face
      // (0 cm = the jamb is the face). Detection has to bridge a gap that starts right at a corner.
      if (type !== 'window' && rng.chance(0.3)) {
        const gap = rng.pick([0, 0, 5, 10, 15]);
        if (width + gap <= free + 20) {
          const loFace = lo - 20;
          const hiFace = hi + 20;
          centre = rng.chance(0.5) ? loFace + gap + width / 2 : hiFace - gap - width / 2;
        }
      }
      out.push({
        wall: wi,
        offsetCm: Math.round(centre),
        widthCm: width,
        type,
        hinge: rng.chance(0.5) ? 'start' : 'end',
        swing: rng.chance(0.5) ? 1 : -1,
      });
    }
  });
  return out.sort((a, b) => a.wall - b.wall || a.offsetCm - b.offsetCm);
}

function pickEntrance(walls: LayoutWall[], rng: Rng): number {
  const cands = walls.map((w, i) => ({ w, i })).filter(({ w }) => w.kind === 'exterior' && length(w) >= 250);
  return cands.length ? rng.pick(cands).i : -1;
}

const overlaps = (a: LRect, b: LRect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

function placeShaded(leaves: LRect[], walls: LayoutWall[], rng: Rng, p: LayoutParams): Shaded[] {
  const out: Shaded[] = [];
  const small = shuffle(
    rng,
    leaves.filter((l) => (l.x1 - l.x0) * (l.y1 - l.y0) <= 110000),
  );
  const pool = small.length
    ? small
    : [...leaves].sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0));
  for (const l of pool.slice(0, rng.int(1, 3))) out.push({ rect: l, kind: 'room' });

  const cands = walls.filter(
    (w) => w.kind === 'exterior' && w.outward && (w.outward.y === 1 || w.outward.x === 1) && length(w) >= 350,
  );
  for (const w of shuffle(rng, cands)) {
    const len = length(w);
    const span = Math.min(len - 200, snap(rng.range(250, 400)));
    if (span < 200) continue;
    const u = unit(w);
    const t0 = snap(rng.range(100, len - 100 - span));
    const s0 = addv(w.a, mul(u, t0));
    const s1 = addv(w.a, mul(u, t0 + span));
    const depth = snap(rng.range(120, 180));
    const o = w.outward as Vec2;
    const e0 = addv(s0, mul(o, depth + w.thicknessCm / 2));
    const e1 = addv(s1, mul(o, depth + w.thicknessCm / 2));
    const rect: LRect = {
      x0: Math.min(s0.x, s1.x, e0.x, e1.x),
      y0: Math.min(s0.y, s1.y, e0.y, e1.y),
      x1: Math.max(s0.x, s1.x, e0.x, e1.x),
      y1: Math.max(s0.y, s1.y, e0.y, e1.y),
    };
    const bad =
      p.keepOut.some((k) => overlaps(rect, k)) ||
      rect.x1 > p.canvas.x1 - 60 ||
      rect.y1 > p.canvas.y1 - 60 ||
      leaves.some(
        (l) => overlaps(rect, { x0: l.x0 - 1, y0: l.y0 - 1, x1: l.x1 + 1, y1: l.y1 + 1 }) && !touchesOnly(rect, l),
      ) ||
      walls.some((o2) => o2 !== w && wallHitsRect(o2, rect));
    if (bad) continue;
    out.push({ rect, kind: 'balcony' });
    break;
  }
  return out;
}

/** The balcony starts at the exterior wall's centre line, so it overlaps the wall's own leaf by half a wall. */
function touchesOnly(rect: LRect, l: LRect): boolean {
  const ix = Math.min(rect.x1, l.x1) - Math.max(rect.x0, l.x0);
  const iy = Math.min(rect.y1, l.y1) - Math.max(rect.y0, l.y0);
  return Math.min(ix, iy) <= 30;
}

function wallHitsRect(w: LayoutWall, r: LRect): boolean {
  const pad = w.thicknessCm / 2;
  const x0 = Math.min(w.a.x, w.b.x) - pad;
  const x1 = Math.max(w.a.x, w.b.x) + pad;
  const y0 = Math.min(w.a.y, w.b.y) - pad;
  const y1 = Math.max(w.a.y, w.b.y) + pad;
  return overlaps({ x0, y0, x1, y1 }, { x0: r.x0 + 30, y0: r.y0 + 30, x1: r.x1 - 30, y1: r.y1 - 30 });
}
