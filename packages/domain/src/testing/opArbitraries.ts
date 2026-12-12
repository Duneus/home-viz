import type { Arbitrary } from 'fast-check';
import * as fc from 'fast-check';
import type { Id, Opening, OpeningType, ProjectDoc, Vec2, Wall } from '../model/types';
import { acceptDetection } from '../ops/detection';
import { placeOpening, updateOpening } from '../ops/openings';
import { updateSettings } from '../ops/settings';
import {
  addWalls,
  applyHeightToAllWalls,
  deleteStructure,
  moveEndpoints,
  moveWalls,
  setWallLength,
  setWallProps,
  splitWall,
} from '../ops/walls';

/** Random sequences over WP-06's own ops (structure). Each step mutates a draft. */
export type StructureOpStep = { label: string; apply(doc: ProjectDoc): void };

/** Raw random numbers of one step; targets are resolved against the document when the step is applied. */
interface Draw {
  f: number[]; // fractions in [0, 1): choose existing entities and positions
  g: number[]; // grid steps in [-12, 12]
  flags: boolean[];
}

const KINDS = [
  'addChain',
  'addChain',
  'addChain',
  'addNear',
  'moveEnd',
  'moveEnd',
  'moveWalls',
  'setLength',
  'setProps',
  'applyHeight',
  'split',
  'delete',
  'placeOpening',
  'placeOpening',
  'updateOpening',
  'updateOpening',
  'accept',
  'settings',
] as const;
type Kind = (typeof KINDS)[number];

/** Uniform in [0, 1) (fc.double clusters near the extremes, which would skew every `f < 0.08` style branch). */
const fraction = fc.integer({ min: 0, max: 9999 }).map((n) => n / 10_000);
const draw: Arbitrary<Draw> = fc.record({
  f: fc.array(fraction, { minLength: 12, maxLength: 12 }),
  g: fc.array(fc.integer({ min: -12, max: 12 }), { minLength: 8, maxLength: 8 }),
  flags: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
});
const command = fc.record({ kind: fc.constantFrom<Kind>(...KINDS), draw });

/** Values that must be rejected or handled: every op sees some of them. */
const WILD = [Number.NaN, Number.POSITIVE_INFINITY, 1e12, 100_001, 0, 0.5, -1, 0.3];
/** Join-tolerance sized offsets (0.5 cm is the tolerance). */
const NOISE = [0, 0, 0, 0, 0.2, 0.4, 0.6, 3];
const GRID_CM = 25;

const pickOf = <T>(items: readonly T[], f: number): T | undefined =>
  items.length === 0 ? undefined : items[Math.min(items.length - 1, Math.floor(f * items.length))];
const sortedWalls = (doc: ProjectDoc): Wall[] => Object.values(doc.walls).sort((a, b) => (a.id < b.id ? -1 : 1));
const sortedOpenings = (doc: ProjectDoc): Opening[] =>
  Object.values(doc.openings).sort((a, b) => (a.id < b.id ? -1 : 1));
const noise = (f: number): number => NOISE[Math.floor(f * NOISE.length)] ?? 0;
/** About one request in twelve carries a wild value. */
const wild = (f: number, g: number, ok: number): number =>
  f < 0.08 ? (WILD[Math.abs(g) % WILD.length] as number) : ok;

function startPoint(doc: ProjectDoc, d: Draw): Vec2 {
  const walls = sortedWalls(doc);
  const wall = pickOf(walls, d.f[1] ?? 0);
  const mode = d.f[2] ?? 0;
  const jitter = { x: noise(d.f[3] ?? 0), y: noise(d.f[4] ?? 0) };
  if (wall && mode < 0.35) {
    const p = (d.flags[0] ?? false) ? wall.a : wall.b;
    return { x: p.x + jitter.x, y: p.y + jitter.y };
  }
  if (wall && mode < 0.7) {
    const t = d.f[5] ?? 0;
    return {
      x: wall.a.x + (wall.b.x - wall.a.x) * t + jitter.x,
      y: wall.a.y + (wall.b.y - wall.a.y) * t + jitter.y,
    };
  }
  return { x: (d.g[0] ?? 0) * GRID_CM, y: (d.g[1] ?? 0) * GRID_CM };
}

function chain(doc: ProjectDoc, d: Draw, uid: (s: string) => Id, count: number): { id: Id; a: Vec2; b: Vec2 }[] {
  const out: { id: Id; a: Vec2; b: Vec2 }[] = [];
  let at = startPoint(doc, d);
  for (let k = 0; k < count; k++) {
    const dx = (d.g[2 + k] ?? 0) * GRID_CM;
    const dy = (d.g[3 + k] ?? 0) * GRID_CM;
    const next = { x: at.x + dx, y: at.y + dy };
    out.push({ id: uid(`w${k}`), a: at, b: next });
    at = next;
  }
  return out;
}

function toStep(kind: Kind, d: Draw, index: number): StructureOpStep {
  const uid = (suffix: string): Id => `s${index}-${suffix}`;
  const f = (n: number) => d.f[n] ?? 0;
  const g = (n: number) => d.g[n] ?? 0;
  const flag = (n: number) => d.flags[n] ?? false;
  const delta = (): Vec2 => ({
    x: wild(f(10), g(0), g(4) * 10 + noise(f(6))),
    y: wild(f(11), g(1), g(5) * 10),
  });

  switch (kind) {
    case 'addChain':
      return {
        label: 'addWalls',
        apply: (doc) => {
          const walls = chain(doc, d, uid, 1 + Math.floor(f(7) * 3));
          const first = walls[0];
          if (first && f(8) < 0.06) first.b = { ...first.a }; // a zero-length chain click
          if (first && f(8) > 0.94) first.b = { x: wild(0, g(2), 0), y: first.b.y };
          addWalls(doc, walls, {
            source: flag(1) ? 'auto' : 'manual',
            thicknessCm: f(9) < 0.05 ? 150 : 5 + Math.floor(f(9) * 30),
            heightCm: 250,
            detectionRunId: flag(1) ? uid('run') : null,
            confidence: flag(1) ? { [uid('w0')]: 0.7 } : undefined,
          });
        },
      };
    case 'addNear':
      return {
        label: 'addWalls',
        apply: (doc) => {
          const a = startPoint(doc, d);
          const len = 40 + g(2) * GRID_CM;
          const horizontal = flag(2);
          addWalls(doc, [
            { id: uid('w0'), a, b: horizontal ? { x: a.x + len, y: a.y } : { x: a.x, y: a.y + len } },
            { id: uid('w1'), a: { x: a.x + noise(f(8)), y: a.y + noise(f(9)) }, b: { x: a.x - len, y: a.y + 90 } },
          ]);
        },
      };
    case 'moveEnd':
      return {
        label: 'moveEndpoints',
        apply: (doc) => {
          const walls = sortedWalls(doc);
          const refs = [0, 1, 2].slice(0, 1 + Math.floor(f(7) * 3)).flatMap((k) => {
            const w = pickOf(walls, f(k));
            return w ? [{ wallId: w.id, end: f(k + 3) < 0.5 ? ('a' as const) : ('b' as const) }] : [];
          });
          moveEndpoints(doc, refs, delta(), { detach: flag(0) });
        },
      };
    case 'moveWalls':
      return {
        label: 'moveWalls',
        apply: (doc) => {
          const walls = sortedWalls(doc);
          const start = Math.floor(f(0) * walls.length);
          const ids = walls.slice(start, start + 1 + Math.floor(f(1) * 3)).map((w) => w.id);
          moveWalls(doc, ids, delta());
        },
      };
    case 'setLength':
      return {
        label: 'setWallLength',
        apply: (doc) => {
          const w = pickOf(sortedWalls(doc), f(0));
          if (w) setWallLength(doc, w.id, wild(f(1), g(0), f(2) < 0.1 ? 0.5 : 5 + f(3) * 500));
        },
      };
    case 'setProps':
      return {
        label: 'setWallProps',
        apply: (doc) => {
          const w = pickOf(sortedWalls(doc), f(0));
          if (w) {
            setWallProps(doc, w.id, {
              thicknessCm: flag(0) ? wild(f(1), g(0), 2 + Math.floor(f(2) * 60)) : undefined,
              heightCm: flag(1) ? wild(f(3), g(1), 50 + Math.floor(f(4) * 400)) : undefined,
            });
          }
        },
      };
    case 'applyHeight':
      return {
        label: 'applyHeightToAllWalls',
        apply: (doc) => applyHeightToAllWalls(doc, wild(f(0), g(0), 200 + f(1) * 200)),
      };
    case 'split':
      return {
        label: 'splitWall',
        apply: (doc) => {
          const w = pickOf(sortedWalls(doc), f(0));
          if (!w) return;
          const length = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
          const s = f(2) < 0.08 ? (f(3) < 0.5 ? 0 : length) : wild(f(1), g(0), f(3) * length);
          splitWall(doc, w.id, s, uid('split'));
        },
      };
    case 'delete':
      return {
        label: 'deleteStructure',
        apply: (doc) => {
          const walls = f(2) < 0.5 ? [pickOf(sortedWalls(doc), f(0))] : [];
          const openings = f(3) < 0.6 ? [pickOf(sortedOpenings(doc), f(1))] : [];
          deleteStructure(doc, {
            wallIds: walls.flatMap((w) => (w ? [w.id] : [])),
            openingIds: openings.flatMap((o) => (o ? [o.id] : [])),
          });
        },
      };
    case 'placeOpening':
      return {
        label: 'placeOpening',
        apply: (doc) => {
          const w = pickOf(sortedWalls(doc), f(0));
          if (!w) return;
          const type = (['door', 'window', 'passage'] as const)[Math.floor(f(1) * 3)] as OpeningType;
          const length = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
          placeOpening(doc, {
            id: uid('o'),
            wallId: f(9) < 0.03 ? 'missing-wall' : w.id,
            type,
            status: flag(0) ? 'suggested' : 'confirmed',
            offsetCm: wild(f(2), g(0), f(3) * length),
            widthCm: wild(f(4), g(1), [20, 30, 80, 90, 120, 400][Math.floor(f(5) * 6)] as number),
            heightCm: type === 'window' ? 120 : 205,
            sillCm: type === 'window' ? 90 : 0,
            hinge: flag(1) ? 'start' : 'end',
            swing: flag(2) ? 'left' : 'right',
            guessedType: null,
          });
        },
      };
    case 'updateOpening':
      return {
        label: 'updateOpening',
        apply: (doc) => {
          const o = pickOf(sortedOpenings(doc), f(0));
          if (!o) return;
          const wall = doc.walls[o.wallId];
          const length = wall ? Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) : 100;
          updateOpening(doc, o.id, {
            offsetCm: flag(0) ? wild(f(1), g(0), f(2) * length) : undefined,
            widthCm: flag(1) ? wild(f(3), g(1), 20 + f(4) * 200) : undefined,
            status: flag(2) ? 'confirmed' : undefined,
            type: f(5) < 0.4 ? (['door', 'window', 'passage'] as const)[Math.floor(f(6) * 3)] : undefined,
            hinge: f(7) < 0.3 ? (flag(3) ? 'start' : 'end') : undefined,
            swing: f(8) < 0.3 ? (flag(3) ? 'left' : 'right') : undefined,
            sillCm: f(9) < 0.2 ? wild(f(10), g(2), f(11) * 100) : undefined,
          });
        },
      };
    case 'accept':
      return {
        label: 'acceptDetection',
        apply: (doc) => {
          const walls = chain(doc, d, uid, 1 + Math.floor(f(7) * 4)).map((w, k) => ({
            ...w,
            thicknessCm: f(8) < 0.08 ? wild(0, g(3), 12) : ([12, 10, 20, 150, 1][(k + Math.floor(f(9) * 5)) % 5] ?? 12),
            confidence: 0.9,
          }));
          const openings: Opening[] = walls.slice(0, 3).map((w, k) => ({
            id: uid(`o${k}`),
            wallId: f(10) < 0.1 ? 'not-in-proposal' : w.id,
            type: 'door',
            status: 'suggested',
            offsetCm: f(k) * Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y),
            widthCm: [60, 80, 120, 900][Math.floor(f(k + 3) * 4)] as number,
            heightCm: 205,
            sillCm: 0,
            hinge: 'start',
            swing: 'left',
            guessedType: 'door',
          }));
          acceptDetection(doc, {
            runId: uid('run'),
            walls,
            openings,
            medianThicknessCm: [8, 12, 15][Math.floor(f(11) * 3)] as number,
            dominantAngleDeg: wild(f(6), g(2), [0, 12, 100, -30][Math.floor(f(5) * 4)] as number),
          });
        },
      };
    case 'settings':
      return {
        label: 'updateSettings',
        apply: (doc) => {
          updateSettings(doc, {
            defaultWallHeightCm: flag(0) ? wild(f(0), g(0), 200 + f(1) * 100) : undefined,
            defaultWallThicknessCm: flag(1) ? wild(f(2), g(1), 5 + f(3) * 30) : undefined,
            dominantAngleDeg: flag(2) ? wild(f(4), g(2), f(5) * 89) : undefined,
            floorShowsPlan: flag(3) ? f(6) < 0.5 : undefined,
            floorColor: f(7) < 0.1 ? 'red' : f(7) < 0.5 ? '#112233' : undefined,
          });
        },
      };
  }
}

/**
 * Up to 30 random steps over every WP-06 op: add walls (chains, zero-length clicks, endpoints near existing ones, ends on
 * centre-lines), move endpoints and walls (joined and detached), type a length, set properties, split, delete, place and
 * update openings, accept a detection proposal, update settings. Targets are picked from the document when a step is
 * applied and a share of the inputs is invalid on purpose (NaN, out of the world, out of range, zero length): such a step
 * must throw a `DomainError` and leave the document unchanged. Ids derive from the step index, so a sequence is replayable.
 */
export const structureOpSequence = (_doc: ProjectDoc): Arbitrary<StructureOpStep[]> =>
  fc.array(command, { minLength: 1, maxLength: 30 }).map((cmds) => cmds.map((c, i) => toStep(c.kind, c.draw, i)));
