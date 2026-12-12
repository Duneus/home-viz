import { type Aabb, aabbOfPoints, aabbOverlap } from '../geom/aabb';
import { convexOverlapDepth } from '../geom/polygon';
import { footprintCorners } from '../items/footprint';
import type { Id, Placement, Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import type { DoorSwing } from '../walls/openingFit';

/** R-46/R-47: penetration (plan) and vertical overlap must exceed this to count; flush contact does not. */
export const COLLISION_EPS_CM = 0.5;
/** R-48: items whose elevation is below this block a door swing. */
const DOOR_BLOCK_ELEVATION_CM = 200;

export type WarningKind = 'item-item' | 'item-wall' | 'blocks-door';
/**
 * `otherId` is the other placement (item-item), the wall id (item-wall) or the opening id (blocks-door).
 * An item-item pair yields ONE warning; `warningsByPlacement` lists it on both items.
 */
export interface Warning {
  kind: WarningKind;
  placementId: Id;
  otherId: Id;
  depthCm: number;
}

interface BlockerEntry {
  wallId: Id;
  polygon: readonly Vec2[];
  box: Aabb;
  zMin: number;
  zMax: number;
}
interface DoorEntry {
  openingId: Id;
  polygon: readonly Vec2[];
  box: Aabb;
}
interface ItemEntry {
  id: Id;
  corners: readonly Vec2[];
  box: Aabb;
  zMin: number;
  zMax: number;
}

/** Precomputed blockers, door sectors and static (colliding) items with AABBs. Opaque to callers. */
export interface CollisionWorld {
  readonly blockers: readonly BlockerEntry[];
  readonly doors: readonly DoorEntry[];
  readonly items: readonly ItemEntry[];
}

const verticalOverlap = (aMin: number, aMax: number, bMin: number, bMax: number): number =>
  Math.min(aMax, bMax) - Math.max(aMin, bMin);

function itemEntry(p: Placement): ItemEntry {
  const corners = footprintCorners(p, { xCm: p.xCm, yCm: p.yCm, rotationDeg: p.rotationDeg });
  return { id: p.id, corners, box: aabbOfPoints(corners), zMin: p.elevationCm, zMax: p.elevationCm + p.heightCm };
}

/** `exclude` leaves placements out of the world (typically the ones being dragged). Non-colliding items never enter. */
export function buildCollisionWorld(args: {
  geometry: WallGeometry;
  doors: DoorSwing[];
  placements: readonly Placement[];
  exclude?: ReadonlySet<Id>;
}): CollisionWorld {
  const blockers: BlockerEntry[] = [];
  for (const b of args.geometry.blockers) {
    if (b.polygon.length < 3) continue;
    blockers.push({
      wallId: b.wallId,
      polygon: b.polygon,
      box: aabbOfPoints(b.polygon),
      zMin: b.zMinCm,
      zMax: b.zMaxCm,
    });
  }
  const doors: DoorEntry[] = args.doors.map((d) => ({
    openingId: d.openingId,
    polygon: d.sector,
    box: aabbOfPoints(d.sector),
  }));
  const items: ItemEntry[] = [];
  for (const p of args.placements) {
    if (!p.collides || args.exclude?.has(p.id)) continue;
    items.push(itemEntry(p));
  }
  return { blockers, doors, items };
}

/**
 * Warnings for `subjects` (each tested at its own pose). Static world items with a subject's id are ignored, so the
 * world may contain stale poses of the dragged items. An item-item pair between a subject and a static item has the
 * subject as `placementId`; a pair of two subjects is reported once, with the smaller id first.
 * Subjects with `collides = false` produce nothing. Order is deterministic (placementId, kind, otherId).
 */
export function checkPlacements(world: CollisionWorld, subjects: readonly Placement[]): Warning[] {
  const colliding = subjects.filter((s) => s.collides);
  const subjectIds = new Set(subjects.map((s) => s.id));
  const entries = colliding.map(itemEntry);
  const out: Warning[] = [];

  entries.forEach((e, index) => {
    const subject = colliding[index] as Placement;
    for (const o of world.items) {
      if (subjectIds.has(o.id)) continue;
      pushItemPair(out, subject.id, e, o.id, o);
    }
    for (let j = index + 1; j < entries.length; j++) {
      const other = entries[j] as ItemEntry;
      const otherId = (colliding[j] as Placement).id;
      if (subject.id < otherId) pushItemPair(out, subject.id, e, otherId, other);
      else pushItemPair(out, otherId, other, subject.id, e);
    }
    pushWallWarnings(out, world, subject.id, e);
    pushDoorWarnings(out, world, subject.id, e, subject.elevationCm);
  });

  return out.sort(compareWarnings);
}

function pushItemPair(out: Warning[], idA: Id, a: ItemEntry, idB: Id, b: ItemEntry): void {
  if (!aabbOverlap(a.box, b.box)) return;
  if (verticalOverlap(a.zMin, a.zMax, b.zMin, b.zMax) <= COLLISION_EPS_CM) return;
  const depth = convexOverlapDepth(a.corners, b.corners);
  if (depth > COLLISION_EPS_CM) out.push({ kind: 'item-item', placementId: idA, otherId: idB, depthCm: depth });
}

function pushWallWarnings(out: Warning[], world: CollisionWorld, id: Id, e: ItemEntry): void {
  const depthByWall = new Map<Id, number>();
  for (const b of world.blockers) {
    if (!aabbOverlap(e.box, b.box)) continue;
    if (verticalOverlap(e.zMin, e.zMax, b.zMin, b.zMax) <= COLLISION_EPS_CM) continue;
    const depth = convexOverlapDepth(e.corners, b.polygon);
    if (depth > COLLISION_EPS_CM && depth > (depthByWall.get(b.wallId) ?? 0)) depthByWall.set(b.wallId, depth);
  }
  for (const [wallId, depthCm] of depthByWall) {
    out.push({ kind: 'item-wall', placementId: id, otherId: wallId, depthCm });
  }
}

function pushDoorWarnings(out: Warning[], world: CollisionWorld, id: Id, e: ItemEntry, elevationCm: number): void {
  if (elevationCm >= DOOR_BLOCK_ELEVATION_CM) return;
  for (const d of world.doors) {
    if (!aabbOverlap(e.box, d.box)) continue;
    const depth = convexOverlapDepth(e.corners, d.polygon);
    if (depth > COLLISION_EPS_CM) {
      out.push({ kind: 'blocks-door', placementId: id, otherId: d.openingId, depthCm: depth });
    }
  }
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const compareWarnings = (a: Warning, b: Warning): number =>
  cmp(a.placementId, b.placementId) || cmp(a.kind, b.kind) || cmp(a.otherId, b.otherId);
