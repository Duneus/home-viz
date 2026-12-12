import type { Arbitrary } from 'fast-check';
import * as fc from 'fast-check';
import { createDefaultDoc } from '../model/defaults';
import type { Id, Opening, ProjectDoc, Vec2, Wall } from '../model/types';
import type { WallNode } from '../walls/topology';

function makeWall(id: Id, a: Vec2, b: Vec2, thicknessCm: number, heightCm = 260): Wall {
  return { id, a, b, thicknessCm, heightCm, source: 'manual', confidence: null, detectionRunId: null };
}

const thickness = fc.double({ min: 5, max: 50, noNaN: true });
const coord = fc.integer({ min: -1000, max: 1000 });
const point: Arbitrary<Vec2> = fc.record({ x: coord, y: coord });

/** A set of walls plus the id->wall record the geometry functions take. */
export interface WallSet {
  walls: Record<Id, Wall>;
}

export interface NodeWalls extends WallSet {
  /** Shared endpoint of every wall. */
  point: Vec2;
}

/**
 * 2-4 walls ending exactly at one point. Outgoing directions are >= 15 deg apart (so no acute mitre limit),
 * thicknesses in [5, 50]. `short` also allows walls shorter than their neighbours' thickness, which
 * produces `degenerate` solids. Each wall is stored a->node or node->b at random.
 */
function nodeWalls(opts: { short?: boolean; minArms?: number; maxArms?: number } = {}): Arbitrary<NodeWalls> {
  const minLen = opts.short ? 1.5 : 60;
  return fc
    .record({
      point,
      arms: fc.integer({ min: opts.minArms ?? 2, max: opts.maxArms ?? 4 }),
      base: fc.double({ min: 0, max: 360, noNaN: true }),
      jitter: fc.array(fc.double({ min: -1, max: 1, noNaN: true }), { minLength: 4, maxLength: 4 }),
      lengths: fc.array(fc.double({ min: minLen, max: 300, noNaN: true }), { minLength: 4, maxLength: 4 }),
      thick: fc.array(thickness, { minLength: 4, maxLength: 4 }),
      flip: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
    })
    .map(({ point: p, arms, base, jitter, lengths, thick, flip }) => {
      const walls: Record<Id, Wall> = {};
      const gap = 360 / arms;
      const room = (gap - 15) / 2;
      for (let i = 0; i < arms; i++) {
        const deg = base + i * gap + (jitter[i] as number) * room * 0.999;
        const rad = (deg * Math.PI) / 180;
        const far = {
          x: p.x + Math.cos(rad) * (lengths[i] as number),
          y: p.y + Math.sin(rad) * (lengths[i] as number),
        };
        const id = `n${i}`;
        walls[id] = (flip[i] as boolean)
          ? makeWall(id, { ...p }, far, thick[i] as number)
          : makeWall(id, far, { ...p }, thick[i] as number);
      }
      return { walls, point: p };
    });
}

/** Two exactly opposite walls of different thickness meeting at a point (collinear node, butt caps). */
function collinearNode(): Arbitrary<NodeWalls> {
  return fc
    .record({
      point,
      deg: fc.double({ min: 0, max: 360, noNaN: true }),
      l1: fc.double({ min: 40, max: 300, noNaN: true }),
      l2: fc.double({ min: 40, max: 300, noNaN: true }),
      t1: thickness,
      t2: thickness,
    })
    .map(({ point: p, deg, l1, l2, t1, t2 }) => {
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return {
        point: p,
        walls: {
          n0: makeWall('n0', { ...p }, { x: p.x + c * l1, y: p.y + s * l1 }, t1),
          n1: makeWall('n1', { x: p.x - c * l2, y: p.y - s * l2 }, { ...p }, t2),
        },
      };
    });
}

/** A host wall with one stem ending on its interior at an angle of at least 5 deg (shallow tees included). */
function teeWalls(): Arbitrary<WallSet & { host: Id; stem: Id }> {
  return fc
    .record({
      p: point,
      deg: fc.double({ min: 0, max: 360, noNaN: true }),
      hostLen: fc.double({ min: 100, max: 500, noNaN: true }),
      t: fc.double({ min: 0.2, max: 0.8, noNaN: true }),
      angle: fc.double({ min: 5, max: 175, noNaN: true }),
      mirror: fc.boolean(),
      stemLen: fc.double({ min: 5, max: 300, noNaN: true }),
      th: thickness,
      ts: thickness,
    })
    .map(({ p, deg, hostLen, t, angle, mirror, stemLen, th, ts }) => {
      const r = (deg * Math.PI) / 180;
      const a = { x: p.x, y: p.y };
      const b = { x: p.x + Math.cos(r) * hostLen, y: p.y + Math.sin(r) * hostLen };
      const on = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const sr = r + ((mirror ? -angle : angle) * Math.PI) / 180;
      const far = { x: on.x + Math.cos(sr) * stemLen, y: on.y + Math.sin(sr) * stemLen };
      return {
        host: 'host',
        stem: 'stem',
        walls: { host: makeWall('host', a, b, th), stem: makeWall('stem', { ...on }, far, ts) },
      };
    });
}

/**
 * Wall records for finiteness properties: random endpoints on a coarse grid (so joins happen), including
 * zero-length walls, walls ending on others and exact duplicates. Not schema-valid on purpose.
 */
function wallSet(opts: { maxWalls?: number } = {}): Arbitrary<WallSet> {
  const snapped = fc.record({ x: fc.integer({ min: 0, max: 8 }), y: fc.integer({ min: 0, max: 8 }) });
  return fc
    .array(fc.record({ a: snapped, b: snapped, t: thickness, h: fc.integer({ min: 50, max: 500 }) }), {
      minLength: 0,
      maxLength: opts.maxWalls ?? 14,
    })
    .map((list) => {
      const walls: Record<Id, Wall> = {};
      list.forEach((w, i) => {
        const id = `w${i}`;
        walls[id] = makeWall(id, { x: w.a.x * 50, y: w.a.y * 50 }, { x: w.b.x * 50, y: w.b.y * 50 }, w.t, w.h);
      });
      return { walls };
    });
}

/** Openings (any status/type) placed anywhere along the given walls, including partly outside the wall. */
function openingsFor(walls: Record<Id, Wall>, maxCount = 12): Arbitrary<Record<Id, Opening>> {
  const ids = Object.keys(walls);
  if (ids.length === 0) return fc.constant({});
  return fc
    .array(
      fc.record({
        wall: fc.constantFrom(...ids),
        type: fc.constantFrom('door', 'window', 'passage'),
        status: fc.constantFrom('suggested', 'confirmed'),
        offset: fc.double({ min: -50, max: 700, noNaN: true }),
        width: fc.double({ min: 20, max: 200, noNaN: true }),
        height: fc.double({ min: 20, max: 400, noNaN: true }),
        sill: fc.double({ min: 0, max: 300, noNaN: true }),
        hinge: fc.constantFrom('start', 'end'),
        swing: fc.constantFrom('left', 'right'),
      }),
      { maxLength: maxCount },
    )
    .map((list) => {
      const out: Record<Id, Opening> = {};
      list.forEach((o, i) => {
        const id = `o${i}`;
        out[id] = {
          id,
          wallId: o.wall,
          type: o.type,
          status: o.status,
          offsetCm: o.offset,
          widthCm: o.width,
          heightCm: o.height,
          sillCm: o.type === 'window' ? o.sill : 0,
          hinge: o.hinge,
          swing: o.swing,
          guessedType: null,
        };
      });
      return out;
    });
}

/** Schema-valid documents: grid-snapped walls of 20-30 cm minimum length, openings anywhere on them. */
function doc(): Arbitrary<ProjectDoc> {
  const snapped = fc.record({ x: fc.integer({ min: 0, max: 10 }), y: fc.integer({ min: 0, max: 10 }) });
  return fc
    .array(fc.record({ a: snapped, b: snapped, t: fc.integer({ min: 2, max: 40 }) }), { maxLength: 12 })
    .chain((list) => {
      const base = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
      list.forEach((w, i) => {
        if (w.a.x === w.b.x && w.a.y === w.b.y) return;
        const id = `w${i}`;
        base.walls[id] = makeWall(id, { x: w.a.x * 30, y: w.a.y * 30 }, { x: w.b.x * 30, y: w.b.y * 30 }, w.t);
      });
      return openingsFor(base.walls).map((openings) => {
        const d = structuredClone(base);
        d.openings = openings;
        return d;
      });
    });
}

function node(): Arbitrary<WallNode> {
  return fc
    .record({
      point,
      members: fc.uniqueArray(
        fc.record({ wallId: fc.constantFrom('w1', 'w2', 'w3', 'w4', 'w5'), end: fc.constantFrom('a', 'b') }),
        { minLength: 2, maxLength: 5, selector: (m) => `${m.wallId}:${m.end}` },
      ),
    })
    .map(({ point: p, members }) => {
      const sorted = [...members].sort((x, y) =>
        x.wallId < y.wallId ? -1 : x.wallId > y.wallId ? 1 : x.end < y.end ? -1 : 1,
      );
      const first = sorted[0] as (typeof sorted)[number];
      return { id: `${first.wallId}:${first.end}`, point: p, members: sorted };
    });
}

/** fast-check arbitraries for geometry properties (A§9.2). */
export const arbitraries = {
  wall: (): Arbitrary<Wall> =>
    fc
      .record({
        a: point,
        d: fc.record({ x: fc.integer({ min: -400, max: 400 }), y: fc.integer({ min: -400, max: 400 }) }),
        t: thickness,
      })
      .filter(({ d }) => Math.hypot(d.x, d.y) >= 5)
      .map(({ a, d, t }) => makeWall('w', a, { x: a.x + d.x, y: a.y + d.y }, t)),
  node,
  doc,
  /** 2-4 walls meeting at one point at >= 15 deg apart. */
  nodeWalls,
  collinearNode,
  teeWalls,
  wallSet,
  openingsFor,
};
