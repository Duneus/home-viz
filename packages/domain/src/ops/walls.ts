import { DomainError } from '../model/errors';
import { MIN_WALL_LENGTH_CM, WALL_HEIGHT_RANGE, WALL_THICKNESS_RANGE } from '../model/limits';
import type { Id, ProjectDoc, Vec2, Wall, WallSource } from '../model/types';
import {
  applyTargets,
  beginEdit,
  commitEdit,
  commitInsert,
  emptyReport,
  neighbourhood,
  planEndTargets,
  planInsertWalls,
  reprojectOwnTees,
  reprojectTees,
  requireFiniteDelta,
  requireInRange,
  setEnd,
  snapshotWalls,
} from '../walls/edit';
import { refitOpenings } from '../walls/openingFit';
import { buildTopology, type EndRef } from '../walls/topology';

export interface StructureReport {
  shrunkOpeningIds: Id[]; // R-25 shrink
  deletedOpeningIds: Id[]; // R-25 delete (< 30 cm) -> undoable toast
  clampedWallIds: Id[]; // thickness clamp (recalibration)
  detachedEnds: EndRef[]; // tees broken because projection missed the host (§2.1d)
  droppedWallIds: Id[]; // walls not written / deleted because shorter than MIN_WALL_LENGTH_CM
}
export interface NewWall {
  id: Id;
  a: Vec2;
  b: Vec2;
}
export interface AddWallsOptions {
  source?: WallSource;
  thicknessCm?: number;
  heightCm?: number;
  detectionRunId?: Id | null;
  confidence?: Record<Id, number>;
}

/**
 * Endpoints within JOIN_TOLERANCE_CM of existing endpoints are written with exactly equal coordinates; within
 * tolerance of a centre-line they are projected onto it (tee). Skips walls shorter than MIN_WALL_LENGTH_CM
 * (listed in droppedWallIds). Defaults come from the project settings. Existing walls are never moved; openings of
 * walls that now meet a thicker wall are re-fitted (R-25).
 */
export function addWalls(doc: ProjectDoc, walls: NewWall[], opts: AddWallsOptions = {}): StructureReport {
  const plan = planInsertWalls(
    doc,
    walls.map((w) => ({ id: w.id, a: w.a, b: w.b, confidence: opts.confidence?.[w.id] ?? null })),
    {
      source: opts.source ?? 'manual',
      thicknessCm: opts.thicknessCm ?? doc.settings.defaultWallThicknessCm,
      heightCm: opts.heightCm ?? doc.settings.defaultWallHeightCm,
      detectionRunId: opts.detectionRunId ?? null,
    },
  );
  return commitInsert(doc, plan);
}

/**
 * detach=false: every endpoint joined to a moved one moves too; tees on moved hosts are re-projected along their
 * own wall direction (§2.1d). detach=true (Alt): only the given endpoints move. Throws DEGENERATE_WALL /
 * OUT_OF_WORLD (and changes nothing) when a wall would get shorter than MIN_WALL_LENGTH_CM or leave the world.
 */
export function moveEndpoints(
  doc: ProjectDoc,
  refs: EndRef[],
  delta: Vec2,
  opts: { detach: boolean },
): StructureReport {
  requireFiniteDelta(delta);
  const edit = beginEdit(doc);
  const topo = buildTopology(edit.before);
  const targets = new Map<string, { ref: EndRef; to: Vec2 }>();
  for (const ref of refs) planEndTargets(edit, topo, ref, delta, opts.detach, targets);
  if (targets.size === 0 || (delta.x === 0 && delta.y === 0)) return emptyReport();
  applyTargets(edit, targets);
  reprojectTees(edit, topo, new Set(targets.keys()));
  return commitEdit(doc, edit);
}

/**
 * A moved wall's own T-attached end is re-projected onto its (unmoved) host along the moved wall's direction
 * (§2.1d mirrored); if the projection misses the host, the end detaches (reported in detachedEnds) and keeps its
 * rigid position. Ends joined to a moved wall at a node move with it, so neighbours stretch.
 */
export function moveWalls(doc: ProjectDoc, wallIds: Id[], delta: Vec2): StructureReport {
  requireFiniteDelta(delta);
  const edit = beginEdit(doc);
  const topo = buildTopology(edit.before);
  const moved = new Set(wallIds);
  const targets = new Map<string, { ref: EndRef; to: Vec2 }>();
  for (const id of [...moved].sort()) {
    if (!edit.after[id]) throw new DomainError('NOT_FOUND', `wall ${id}`);
    for (const end of ['a', 'b'] as const) planEndTargets(edit, topo, { wallId: id, end }, delta, false, targets);
  }
  if (targets.size === 0 || (delta.x === 0 && delta.y === 0)) return emptyReport();
  applyTargets(edit, targets);
  const own = reprojectOwnTees(edit, topo, moved);
  reprojectTees(edit, topo, new Set([...targets.keys(), ...own]));
  return commitEdit(doc, edit);
}

/** a stays fixed, b moves along the wall's direction; neighbours at b follow. */
export function setWallLength(doc: ProjectDoc, wallId: Id, lengthCm: number): StructureReport {
  const wall = doc.walls[wallId];
  if (!wall) throw new DomainError('NOT_FOUND', `wall ${wallId}`);
  if (!Number.isFinite(lengthCm)) throw new DomainError('INVALID_ARGUMENT', 'length is not finite');
  if (lengthCm < MIN_WALL_LENGTH_CM) {
    throw new DomainError('DEGENERATE_WALL', `a wall must be at least ${MIN_WALL_LENGTH_CM} cm long`);
  }
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const current = Math.hypot(dx, dy);
  if (!(current > 0)) throw new DomainError('DEGENERATE_WALL', `wall ${wallId} has no direction`);
  const k = (lengthCm - current) / current;
  return moveEndpoints(doc, [{ wallId, end: 'b' }], { x: dx * k, y: dy * k }, { detach: false });
}

export function setWallProps(
  doc: ProjectDoc,
  wallId: Id,
  patch: { thicknessCm?: number; heightCm?: number },
): StructureReport {
  const wall = doc.walls[wallId];
  if (!wall) throw new DomainError('NOT_FOUND', `wall ${wallId}`);
  if (patch.thicknessCm !== undefined) requireInRange(patch.thicknessCm, WALL_THICKNESS_RANGE, 'thicknessCm');
  if (patch.heightCm !== undefined) requireInRange(patch.heightCm, WALL_HEIGHT_RANGE, 'heightCm');
  const report = emptyReport();
  if (patch.heightCm !== undefined) wall.heightCm = patch.heightCm;
  if (patch.thicknessCm !== undefined && patch.thicknessCm !== wall.thicknessCm) {
    wall.thicknessCm = patch.thicknessCm;
    const affected = neighbourhood([buildTopology(snapshotWalls(doc.walls))], [wallId]);
    Object.assign(report, refitOpenings(doc, affected));
  }
  return report;
}

/** "Apply to all walls" (R-22). The default for new walls is a project setting (updateSettings). */
export function applyHeightToAllWalls(doc: ProjectDoc, heightCm: number): void {
  requireInRange(heightCm, WALL_HEIGHT_RANGE, 'heightCm');
  for (const wall of Object.values(doc.walls)) wall.heightCm = heightCm;
}

/**
 * Splits a wall at `sCm` from a into two collinear walls that join at the new point. The new wall takes the b side
 * with the same properties; openings move by their centre and are re-fitted. Throws DEGENERATE_WALL when either part
 * would be shorter than MIN_WALL_LENGTH_CM.
 */
export function splitWall(doc: ProjectDoc, wallId: Id, sCm: number, newWallId: Id): StructureReport {
  const wall = doc.walls[wallId];
  if (!wall) throw new DomainError('NOT_FOUND', `wall ${wallId}`);
  if (newWallId in doc.walls) throw new DomainError('INVALID_ARGUMENT', `wall id ${newWallId} is in use`);
  if (!Number.isFinite(sCm)) throw new DomainError('INVALID_ARGUMENT', 'split position is not finite');
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  if (!(sCm >= MIN_WALL_LENGTH_CM && length - sCm >= MIN_WALL_LENGTH_CM)) {
    throw new DomainError('DEGENERATE_WALL', 'both parts of a split wall must be at least the minimum length');
  }
  const t = sCm / length;
  const edit = beginEdit(doc);
  const point: Vec2 = { x: wall.a.x + (wall.b.x - wall.a.x) * t, y: wall.a.y + (wall.b.y - wall.a.y) * t };
  edit.after[newWallId] = {
    id: newWallId,
    a: { x: point.x, y: point.y },
    b: { x: wall.b.x, y: wall.b.y },
    thicknessCm: wall.thicknessCm,
    heightCm: wall.heightCm,
    source: wall.source,
    confidence: wall.confidence,
    detectionRunId: wall.detectionRunId,
  };
  // The split point is a node of its own; welding keeps it exactly equal to a wall end it happens to meet (§2.1a).
  setEnd(edit, { wallId, end: 'b' }, point);
  setEnd(edit, { wallId: newWallId, end: 'a' }, point);
  return commitEdit(doc, edit, () => {
    const first = edit.after[wallId] as Wall;
    const cut = Math.hypot(first.b.x - first.a.x, first.b.y - first.a.y);
    for (const o of Object.values(doc.openings)) {
      if (o.wallId === wallId && o.offsetCm >= cut) {
        o.wallId = newWallId;
        o.offsetCm -= cut;
      }
    }
  });
}

/**
 * Cascades openings of deleted walls. Unknown ids throw NOT_FOUND before anything is deleted. Walls that were joined
 * to a deleted wall are re-fitted (a node can turn into a tee, which widens the end clearance); the contract returns
 * void, so those R-25 changes are not reported.
 */
export function deleteStructure(doc: ProjectDoc, sel: { wallIds: Id[]; openingIds: Id[] }): void {
  for (const id of sel.wallIds) if (!(id in doc.walls)) throw new DomainError('NOT_FOUND', `wall ${id}`);
  for (const id of sel.openingIds) if (!(id in doc.openings)) throw new DomainError('NOT_FOUND', `opening ${id}`);
  const walls = new Set(sel.wallIds);
  const neighbours =
    walls.size > 0
      ? neighbourhood([buildTopology(snapshotWalls(doc.walls))], [...walls]).filter((id) => !walls.has(id))
      : [];
  for (const o of Object.values(doc.openings)) if (walls.has(o.wallId)) delete doc.openings[o.id];
  for (const id of sel.openingIds) delete doc.openings[id];
  for (const id of walls) delete doc.walls[id];
  if (neighbours.length > 0) refitOpenings(doc, neighbours);
}
