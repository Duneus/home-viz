// Endpoint and wall editing behind ops/walls.ts (§2.1d). Everything here works on plain snapshots of the walls, so a
// request is planned, validated and only then written to the (possibly immer draft) document: a thrown DomainError
// leaves the document untouched.
import { DomainError } from '../model/errors';
import { MIN_WALL_LENGTH_CM, WALL_HEIGHT_RANGE, WALL_THICKNESS_RANGE, WORLD_EXTENT_CM } from '../model/limits';
import type { Id, ProjectDoc, Vec2, Wall } from '../model/types';
import type { StructureReport } from '../ops/walls';
import { refitOpenings } from './openingFit';
import { buildTopology, type EndRef, type WallEnd, type WallTopology } from './topology';

type Walls = Record<Id, Wall>;
type EndKey = string;

const endKey = (wallId: Id, end: WallEnd): EndKey => `${end}:${wallId}`;
const refKey = (ref: EndRef): EndKey => endKey(ref.wallId, ref.end);
const endOf = (w: Wall, end: WallEnd): Vec2 => (end === 'a' ? w.a : w.b);
const WALL_ENDS = ['a', 'b'] as const;

/** Relative sine below which a re-projected wall counts as parallel to its host. */
const PARALLEL_SINE = 1e-6;

/** A working copy of an edit: plain data, never a draft. */
export interface WallEdit {
  before: Walls;
  after: Walls;
  /** Ends written by the request (explicit, joined, re-projected): the only ends the weld may move. */
  touched: Map<EndKey, EndRef>;
  detachedEnds: EndRef[];
}

/** Plain copy of every wall (safe to read repeatedly from an immer draft). */
export function snapshotWalls(walls: Walls): Walls {
  const out: Walls = {};
  for (const id of Object.keys(walls)) {
    const w = walls[id] as Wall;
    out[id] = { ...w, a: { x: w.a.x, y: w.a.y }, b: { x: w.b.x, y: w.b.y } };
  }
  return out;
}

export function beginEdit(doc: ProjectDoc): WallEdit {
  const before = snapshotWalls(doc.walls);
  return { before, after: snapshotWalls(before), touched: new Map(), detachedEnds: [] };
}

function requireWall(edit: WallEdit, id: Id): Wall {
  const w = edit.after[id];
  if (!w) throw new DomainError('NOT_FOUND', `wall ${id}`);
  return w;
}

function requireFiniteVec(v: Vec2, what: string): void {
  if (!(Number.isFinite(v.x) && Number.isFinite(v.y))) throw new DomainError('INVALID_ARGUMENT', `${what}: not finite`);
}

export const requireFiniteDelta = (delta: Vec2): void => requireFiniteVec(delta, 'delta');

export function setEnd(edit: WallEdit, ref: EndRef, p: Vec2): void {
  const w = requireWall(edit, ref.wallId);
  if (ref.end === 'a') w.a = { x: p.x, y: p.y };
  else w.b = { x: p.x, y: p.y };
  edit.touched.set(refKey(ref), { wallId: ref.wallId, end: ref.end });
}

/** Moves every end of the node an end belongs to (or just the end) by `delta`, from the node's point. */
export function planEndTargets(
  edit: WallEdit,
  topo: WallTopology,
  ref: EndRef,
  delta: Vec2,
  detach: boolean,
  out: Map<EndKey, { ref: EndRef; to: Vec2 }>,
): void {
  const join = topo.ends[ref.wallId]?.[ref.end];
  if (!detach && join?.kind === 'node') {
    const node = topo.nodes[join.nodeId];
    if (node) {
      const to = { x: node.point.x + delta.x, y: node.point.y + delta.y };
      for (const m of node.members) out.set(refKey(m), { ref: m, to });
      return;
    }
  }
  const p = endOf(requireWall(edit, ref.wallId), ref.end);
  out.set(refKey(ref), { ref, to: { x: p.x + delta.x, y: p.y + delta.y } });
}

export function applyTargets(edit: WallEdit, targets: Map<EndKey, { ref: EndRef; to: Vec2 }>): void {
  for (const t of targets.values()) setEnd(edit, t.ref, t.to);
}

interface Hit {
  point: Vec2;
}

/** Intersection of the line through `p` along `dir` with the centre-line of `host`; null if parallel or off its extent. */
function projectAlong(p: Vec2, dir: Vec2, host: Wall): Hit | null {
  const hx = host.b.x - host.a.x;
  const hy = host.b.y - host.a.y;
  const dl = Math.hypot(dir.x, dir.y);
  const hl = Math.hypot(hx, hy);
  if (!(dl > 0 && hl > 0)) return null;
  const denom = dir.x * hy - dir.y * hx; // d x h
  if (Math.abs(denom) < PARALLEL_SINE * dl * hl) return null;
  const s = ((host.a.x - p.x) * dir.y - (host.a.y - p.y) * dir.x) / denom;
  if (!(s >= 0 && s <= 1)) return null;
  return { point: { x: host.a.x + hx * s, y: host.a.y + hy * s } };
}

/**
 * Tee ends hosted by walls whose centre-line or extent changed are re-projected onto the host along their own
 * (original) wall direction; a miss breaks the attachment and the end stays where it is (§2.1d). Re-projected walls
 * change extent themselves, so their own tees follow. Ends in `skip` were written explicitly and are left alone.
 */
export function reprojectTees(edit: WallEdit, topo: WallTopology, skip: ReadonlySet<EndKey>): void {
  const queue: Id[] = [];
  const queued = new Set<Id>();
  const seed = (id: Id) => {
    if (!queued.has(id)) {
      queued.add(id);
      queue.push(id);
    }
  };
  for (const ref of edit.touched.values()) seed(ref.wallId);
  const handled = new Set<EndKey>(skip);
  for (let i = 0; i < queue.length; i++) {
    const hostId = queue[i] as Id;
    const host = edit.after[hostId];
    if (!host) continue;
    for (const t of topo.teesOnHost[hostId] ?? []) {
      const key = refKey(t);
      if (handled.has(key)) continue;
      handled.add(key);
      const own = edit.before[t.wallId];
      if (!own) continue;
      const p = endOf(own, t.end);
      const other = endOf(own, t.end === 'a' ? 'b' : 'a');
      const hit = projectAlong(p, { x: p.x - other.x, y: p.y - other.y }, host);
      if (hit) {
        setEnd(edit, t, hit.point);
        seed(t.wallId);
      } else edit.detachedEnds.push({ wallId: t.wallId, end: t.end });
    }
  }
}

/**
 * moveWalls: a moved wall's own tee end is re-projected onto its unmoved host along the wall's direction; a miss
 * detaches it (reported) and the end keeps its rigid position.
 */
export function reprojectOwnTees(edit: WallEdit, topo: WallTopology, moved: ReadonlySet<Id>): Set<EndKey> {
  const done = new Set<EndKey>();
  for (const id of [...moved].sort()) {
    const own = edit.after[id] as Wall;
    for (const end of WALL_ENDS) {
      const join = topo.ends[id]?.[end];
      if (join?.kind !== 'tee' || moved.has(join.hostWallId)) continue;
      const host = edit.after[join.hostWallId];
      if (!host) continue;
      done.add(endKey(id, end));
      const hit = projectAlong(endOf(own, end), { x: own.b.x - own.a.x, y: own.b.y - own.a.y }, host);
      if (hit) setEnd(edit, { wallId: id, end }, hit.point);
      else edit.detachedEnds.push({ wallId: id, end });
    }
  }
  return done;
}

/**
 * Writes exactly equal coordinates for every node that contains a touched end (§2.1a). The anchor is an untouched
 * member when there is one, so existing walls do not move. Touched ends only move onto positions of their own
 * cluster, which keeps the pass stable (one pass suffices).
 */
export function weldTouched(edit: WallEdit): void {
  if (edit.touched.size === 0) return;
  const topo = buildTopology(edit.after);
  for (const node of Object.values(topo.nodes)) {
    const touched = node.members.filter((m) => edit.touched.has(refKey(m)));
    if (touched.length === 0) continue;
    const anchorRef = node.members.find((m) => !edit.touched.has(refKey(m))) ?? node.members[0];
    if (!anchorRef) continue;
    const anchorWall = edit.after[anchorRef.wallId] as Wall;
    const point = { ...endOf(anchorWall, anchorRef.end) };
    for (const m of touched) setEnd(edit, m, point);
  }
}

/** Throws unless every changed wall has finite, in-world coordinates and keeps at least MIN_WALL_LENGTH_CM. */
export function validateEdit(edit: WallEdit): Id[] {
  const changed: Id[] = [];
  for (const id of Object.keys(edit.after).sort()) {
    const w = edit.after[id] as Wall;
    const old = edit.before[id];
    if (old && sameEnds(old, w)) continue;
    changed.push(id);
    for (const p of [w.a, w.b]) {
      requireFiniteVec(p, `wall ${id}`);
      if (Math.abs(p.x) > WORLD_EXTENT_CM || Math.abs(p.y) > WORLD_EXTENT_CM) {
        throw new DomainError('OUT_OF_WORLD', `wall ${id} would leave the world`);
      }
    }
  }
  for (const id of changed) {
    const w = edit.after[id] as Wall;
    if (Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) < MIN_WALL_LENGTH_CM) {
      throw new DomainError('DEGENERATE_WALL', `wall ${id} would be shorter than ${MIN_WALL_LENGTH_CM} cm`);
    }
  }
  return changed;
}

const sameEnds = (p: Wall, q: Wall): boolean =>
  p.a.x === q.a.x && p.a.y === q.a.y && p.b.x === q.b.x && p.b.y === q.b.y;

/** Ids of `ids` plus every wall joined to or hosting them, in either topology. */
export function neighbourhood(topologies: readonly WallTopology[], ids: readonly Id[]): Id[] {
  const out = new Set<Id>(ids);
  for (const topo of topologies) {
    for (const id of ids) {
      const ends = topo.ends[id];
      for (const end of WALL_ENDS) {
        const join = ends?.[end];
        if (join?.kind === 'node') for (const m of topo.nodes[join.nodeId]?.members ?? []) out.add(m.wallId);
        else if (join?.kind === 'tee') out.add(join.hostWallId);
      }
      for (const t of topo.teesOnHost[id] ?? []) out.add(t.wallId);
    }
  }
  return [...out].sort();
}

export const emptyReport = (): StructureReport => ({
  shrunkOpeningIds: [],
  deletedOpeningIds: [],
  clampedWallIds: [],
  detachedEnds: [],
  droppedWallIds: [],
});

/**
 * Weld, validate, write the changed ends (and walls the edit added), run `beforeRefit`, and re-fit the openings of every wall the edit can influence (R-25).
 * Nothing is written before validation succeeds.
 */
export function commitEdit(doc: ProjectDoc, edit: WallEdit, beforeRefit?: () => void): StructureReport {
  weldTouched(edit);
  const changed = validateEdit(edit);
  for (const id of changed) {
    const w = edit.after[id] as Wall;
    const old = edit.before[id];
    if (!old) {
      doc.walls[id] = { ...w, a: { x: w.a.x, y: w.a.y }, b: { x: w.b.x, y: w.b.y } };
      continue;
    }
    const target = doc.walls[id] as Wall;
    if (w.a.x !== old.a.x || w.a.y !== old.a.y) target.a = { x: w.a.x, y: w.a.y };
    if (w.b.x !== old.b.x || w.b.y !== old.b.y) target.b = { x: w.b.x, y: w.b.y };
  }
  beforeRefit?.();
  const report = emptyReport();
  report.detachedEnds = edit.detachedEnds;
  if (changed.length === 0) return report;
  const affected = neighbourhood([buildTopology(edit.before), buildTopology(edit.after)], changed);
  Object.assign(report, refitOpenings(doc, affected));
  return report;
}

/** Node ends of a new wall batch within JOIN_TOLERANCE_CM share exact coordinates; tees land exactly on the host. */
export function snapNewEnds(edit: WallEdit): void {
  weldTouched(edit);
  const topo = buildTopology(edit.after);
  let projected = false;
  for (const ref of [...edit.touched.values()]) {
    const join = topo.ends[ref.wallId]?.[ref.end];
    if (join?.kind !== 'tee') continue;
    const host = edit.after[join.hostWallId] as Wall;
    const length = Math.hypot(host.b.x - host.a.x, host.b.y - host.a.y);
    const s = join.sOnHostCm / length;
    setEnd(edit, ref, { x: host.a.x + (host.b.x - host.a.x) * s, y: host.a.y + (host.b.y - host.a.y) * s });
    projected = true;
  }
  if (projected) weldTouched(edit);
}

export interface NewWallSpec {
  id: Id;
  a: Vec2;
  b: Vec2;
  /** Out-of-range values are clamped and reported; undefined uses the batch default. */
  thicknessCm?: number;
  confidence?: number | null;
}
export interface InsertDefaults {
  source: Wall['source'];
  thicknessCm: number;
  heightCm: number;
  detectionRunId: Id | null;
}
export interface InsertPlan {
  edit: WallEdit;
  added: Id[];
  dropped: Id[];
  clamped: Id[];
}

const clampTo = (v: number, range: readonly [number, number]): number => Math.min(range[1], Math.max(range[0], v));

export function requireInRange(v: number, range: readonly [number, number], what: string): void {
  if (!(Number.isFinite(v) && v >= range[0] && v <= range[1])) {
    throw new DomainError('INVALID_ARGUMENT', `${what} must be within [${range[0]}, ${range[1]}]`);
  }
}

/**
 * Plans a batch of new walls: validation (ids, finite world coordinates, ranges), walls shorter than
 * MIN_WALL_LENGTH_CM dropped (before and after snapping), endpoints within the join tolerance written exactly equal,
 * endpoints within tolerance of a centre-line projected onto it. Existing walls are never moved.
 */
export function planInsertWalls(doc: ProjectDoc, specs: readonly NewWallSpec[], defaults: InsertDefaults): InsertPlan {
  const edit = beginEdit(doc);
  const seen = new Set<Id>();
  const dropped: Id[] = [];
  const clamped: Id[] = [];
  const added: Id[] = [];
  requireInRange(defaults.thicknessCm, WALL_THICKNESS_RANGE, 'thicknessCm');
  requireInRange(defaults.heightCm, WALL_HEIGHT_RANGE, 'heightCm');
  for (const spec of specs) {
    if (seen.has(spec.id) || spec.id in doc.walls) {
      throw new DomainError('INVALID_ARGUMENT', `duplicate wall id ${spec.id}`);
    }
    seen.add(spec.id);
    for (const p of [spec.a, spec.b]) {
      requireFiniteVec(p, `wall ${spec.id}`);
      if (Math.abs(p.x) > WORLD_EXTENT_CM || Math.abs(p.y) > WORLD_EXTENT_CM) {
        throw new DomainError('OUT_OF_WORLD', `wall ${spec.id} is outside the world`);
      }
    }
    if (spec.confidence != null && !Number.isFinite(spec.confidence)) {
      throw new DomainError('INVALID_ARGUMENT', `wall ${spec.id}: confidence not finite`);
    }
    let thicknessCm = defaults.thicknessCm;
    if (spec.thicknessCm !== undefined) {
      if (!Number.isFinite(spec.thicknessCm)) {
        throw new DomainError('INVALID_ARGUMENT', `wall ${spec.id}: thickness not finite`);
      }
      thicknessCm = clampTo(spec.thicknessCm, WALL_THICKNESS_RANGE);
      if (thicknessCm !== spec.thicknessCm) clamped.push(spec.id);
    }
    if (Math.hypot(spec.b.x - spec.a.x, spec.b.y - spec.a.y) < MIN_WALL_LENGTH_CM) {
      dropped.push(spec.id);
      continue;
    }
    edit.after[spec.id] = {
      id: spec.id,
      a: { x: spec.a.x, y: spec.a.y },
      b: { x: spec.b.x, y: spec.b.y },
      thicknessCm,
      heightCm: defaults.heightCm,
      source: defaults.source,
      confidence: spec.confidence ?? null,
      detectionRunId: defaults.detectionRunId,
    };
    edit.touched.set(endKey(spec.id, 'a'), { wallId: spec.id, end: 'a' });
    edit.touched.set(endKey(spec.id, 'b'), { wallId: spec.id, end: 'b' });
    added.push(spec.id);
  }
  snapNewEnds(edit);
  // Snapping moves ends by at most the join tolerance; a wall that collapses is dropped like a zero-length one.
  for (const id of [...added]) {
    const w = edit.after[id] as Wall;
    if (Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) >= MIN_WALL_LENGTH_CM) continue;
    delete edit.after[id];
    edit.touched.delete(endKey(id, 'a'));
    edit.touched.delete(endKey(id, 'b'));
    added.splice(added.indexOf(id), 1);
    dropped.push(id);
  }
  return { edit, added, dropped, clamped };
}

/** Writes the walls of a plan and re-fits the openings of the walls they touch (R-25). */
export function commitInsert(doc: ProjectDoc, plan: InsertPlan): StructureReport {
  validateEdit(plan.edit);
  for (const id of plan.added) doc.walls[id] = { ...(plan.edit.after[id] as Wall) };
  const report = emptyReport();
  report.droppedWallIds = [...plan.dropped];
  report.clampedWallIds = [...plan.clamped];
  if (plan.added.length === 0) return report;
  const affected = neighbourhood([buildTopology(plan.edit.after)], plan.added);
  const refit = refitOpenings(doc, affected);
  report.shrunkOpeningIds = refit.shrunkOpeningIds;
  report.deletedOpeningIds = refit.deletedOpeningIds;
  return report;
}
