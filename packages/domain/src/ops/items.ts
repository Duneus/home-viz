import { footprintCorners, type Pose } from '../items/footprint';
import { DomainError } from '../model/errors';
import {
  ITEM_DEPTH_RANGE,
  ITEM_ELEVATION_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
  inRange,
  WORLD_EXTENT_CM,
} from '../model/limits';
import type { Id, Placement, ProjectDoc } from '../model/types';

export type PlacementPatch = Partial<Omit<Placement, 'id' | 'layoutId' | 'lineageId'>>;

/** Default offset of a duplicate (R-33). */
export const DUPLICATE_OFFSET_CM = 20;

const HEX_COLOR = /^#[0-9a-f]{6}$/;
const IMMUTABLE_KEYS = ['id', 'layoutId', 'lineageId'] as const;

/** Degrees into [0, 360); never returns 360 (a tiny negative angle would round to it). */
function normalizeDeg(deg: number): number {
  const r = deg % 360;
  const n = r < 0 ? r + 360 : r + 0;
  return n >= 360 ? 0 : n;
}

/** cos and sin of an angle in degrees; exact for multiples of 90 so quarter turns do not drift. */
function cosSin(deg: number): { c: number; s: number } {
  const d = normalizeDeg(deg);
  if (d === 0) return { c: 1, s: 0 };
  if (d === 90) return { c: 0, s: 1 };
  if (d === 180) return { c: -1, s: 0 };
  if (d === 270) return { c: 0, s: -1 };
  const t = (d * Math.PI) / 180;
  return { c: Math.cos(t), s: Math.sin(t) };
}

const isWorldCoord = (v: number) => Number.isFinite(v) && Math.abs(v) <= WORLD_EXTENT_CM;

function requireWorld(x: number, y: number, what: string): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new DomainError('INVALID_ARGUMENT', `${what}: not finite`);
  if (!isWorldCoord(x) || !isWorldCoord(y)) throw new DomainError('OUT_OF_WORLD', `${what}: outside the world`);
}

function requirePlacement(doc: ProjectDoc, id: Id): Placement {
  const p = doc.placements[id];
  if (!p) throw new DomainError('NOT_FOUND', `placement ${id}`);
  return p;
}

/** Throws unless `p` would pass the placement schema (rotation excepted: callers normalise it). */
function validatePlacement(p: Placement): void {
  const bad = (field: string): never => {
    throw new DomainError('INVALID_ARGUMENT', `placement ${p.id}: invalid ${field}`);
  };
  const nameLength = p.name.length;
  if (nameLength < ITEM_NAME_LENGTH_RANGE[0] || nameLength > ITEM_NAME_LENGTH_RANGE[1]) bad('name');
  if (!inRange(p.widthCm, ITEM_WIDTH_RANGE)) bad('widthCm');
  if (!inRange(p.depthCm, ITEM_DEPTH_RANGE)) bad('depthCm');
  if (!inRange(p.heightCm, ITEM_HEIGHT_RANGE)) bad('heightCm');
  if (!inRange(p.elevationCm, ITEM_ELEVATION_RANGE)) bad('elevationCm');
  if (!HEX_COLOR.test(p.color)) bad('color');
  if (!Number.isFinite(p.sortIndex)) bad('sortIndex');
  if (!Number.isFinite(p.rotationDeg)) bad('rotationDeg');
  if ((p.kind === 'catalog') !== (p.catalogType !== null)) bad('catalogType');
  if ((p.kind === 'model') !== (p.modelAssetId !== null)) bad('modelAssetId');
  requireWorld(p.xCm, p.yCm, `placement ${p.id}`);
}

/** Adds placements. Every request is validated before anything is written, so a throw leaves the document untouched. */
export function addPlacements(doc: ProjectDoc, ps: Placement[]): void {
  const added = new Set<Id>();
  for (const p of ps) {
    if (!(p.layoutId in doc.layouts)) throw new DomainError('NOT_FOUND', `layout ${p.layoutId}`);
    if (p.id in doc.placements || added.has(p.id)) throw new DomainError('INVALID_ARGUMENT', `duplicate id ${p.id}`);
    validatePlacement(p);
    added.add(p.id);
  }
  for (const p of ps) doc.placements[p.id] = { ...p, rotationDeg: normalizeDeg(p.rotationDeg) };
}

/** Inspector edits. Applies every field as given, also to locked placements (the lock flag itself goes through here). */
export function updatePlacements(doc: ProjectDoc, patches: Record<Id, PlacementPatch>): void {
  const merged: [Placement, Placement][] = [];
  for (const [id, patch] of Object.entries(patches)) {
    const target = requirePlacement(doc, id);
    for (const key of IMMUTABLE_KEYS) {
      if (key in patch) throw new DomainError('INVALID_ARGUMENT', `${key} cannot be patched`);
    }
    const next: Placement = { ...target };
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value;
    }
    validatePlacement(next);
    next.rotationDeg = normalizeDeg(next.rotationDeg);
    merged.push([target, next]);
  }
  for (const [target, next] of merged) {
    for (const key of Object.keys(next) as (keyof Placement)[]) {
      if (target[key] !== next[key]) (target as unknown as Record<string, unknown>)[key] = next[key];
    }
  }
}

/** Drags and nudges. Locked placements are skipped (R-40). */
export function setPoses(doc: ProjectDoc, poses: Record<Id, Pose>): void {
  const targets: [Placement, Pose][] = [];
  for (const [id, pose] of Object.entries(poses)) {
    const p = requirePlacement(doc, id);
    requireWorld(pose.xCm, pose.yCm, `pose of ${id}`);
    if (!Number.isFinite(pose.rotationDeg)) throw new DomainError('INVALID_ARGUMENT', `pose of ${id}: not finite`);
    if (!p.locked) targets.push([p, pose]);
  }
  for (const [p, pose] of targets) {
    p.xCm = pose.xCm;
    p.yCm = pose.yCm;
    p.rotationDeg = normalizeDeg(pose.rotationDeg);
  }
}

/**
 * Rotates clockwise on screen by `deltaDeg`. `'each'` turns every placement about its own centre; `'group'` turns the
 * centres about the centre of the group's axis-aligned footprint bounding box and each placement about itself (R-39).
 * Locked placements are skipped and do not count for the pivot (R-40).
 */
export function rotatePlacements(doc: ProjectDoc, ids: Id[], deltaDeg: number, pivot: 'each' | 'group'): void {
  if (!Number.isFinite(deltaDeg)) throw new DomainError('INVALID_ARGUMENT', 'deltaDeg is not finite');
  const targets = [...new Set(ids)].map((id) => requirePlacement(doc, id)).filter((p) => !p.locked);
  if (targets.length === 0) return;

  let center: { x: number; y: number } | null = null;
  if (pivot === 'group' && targets.length > 1) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const p of targets) {
      for (const corner of footprintCorners(p, p)) {
        minX = Math.min(minX, corner.x);
        maxX = Math.max(maxX, corner.x);
        minY = Math.min(minY, corner.y);
        maxY = Math.max(maxY, corner.y);
      }
    }
    center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }

  const { c, s } = cosSin(deltaDeg);
  const next = targets.map((p) => {
    let x = p.xCm;
    let y = p.yCm;
    if (center) {
      const dx = p.xCm - center.x;
      const dy = p.yCm - center.y;
      x = center.x + dx * c - dy * s;
      y = center.y + dx * s + dy * c;
    }
    requireWorld(x, y, `placement ${p.id}`);
    return { p, x, y, rotationDeg: normalizeDeg(p.rotationDeg + deltaDeg) };
  });
  for (const { p, x, y, rotationDeg } of next) {
    p.xCm = x;
    p.yCm = y;
    p.rotationDeg = rotationDeg;
  }
}

/**
 * Mod+D (R-33): each copy is a snapshot of its source in the same layout, shifted by `offsetCm` in x and y, drawn on
 * top (new sortIndex), unlocked, and given a NEW lineage (R-60). Copies are made from the state before the call.
 */
export function duplicatePlacements(
  doc: ProjectDoc,
  copies: { sourceId: Id; newId: Id; newLineageId: Id }[],
  offsetCm: number = DUPLICATE_OFFSET_CM,
): void {
  if (!Number.isFinite(offsetCm)) throw new DomainError('INVALID_ARGUMENT', 'offsetCm is not finite');
  const nextSort = new Map<Id, number>();
  const made: Placement[] = [];
  const newIds = new Set<Id>();
  for (const { sourceId, newId, newLineageId } of copies) {
    const source = requirePlacement(doc, sourceId);
    if (newId in doc.placements || newIds.has(newId)) {
      throw new DomainError('INVALID_ARGUMENT', `duplicate id ${newId}`);
    }
    if (newLineageId === source.lineageId)
      throw new DomainError('INVALID_ARGUMENT', 'a duplicate needs a new lineageId');
    requireWorld(source.xCm + offsetCm, source.yCm + offsetCm, `copy of ${sourceId}`);
    let sortIndex = nextSort.get(source.layoutId);
    if (sortIndex === undefined) {
      const sameLayout = Object.values(doc.placements).filter((p) => p.layoutId === source.layoutId);
      sortIndex = 1 + Math.max(-1, ...sameLayout.map((p) => p.sortIndex));
    }
    nextSort.set(source.layoutId, sortIndex + 1);
    newIds.add(newId);
    made.push({
      ...source,
      id: newId,
      lineageId: newLineageId,
      xCm: source.xCm + offsetCm,
      yCm: source.yCm + offsetCm,
      locked: false,
      sortIndex,
    });
  }
  for (const p of made) doc.placements[p.id] = p;
}

export function deletePlacements(doc: ProjectDoc, ids: Id[]): void {
  for (const id of ids) requirePlacement(doc, id);
  for (const id of ids) delete doc.placements[id];
}
