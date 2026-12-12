import type { Id, ProjectDoc } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import { type DoorSwing, doorSwing } from '../walls/openingFit';
import { buildCollisionWorld, checkPlacements, type Warning } from './collisions';

/** Full pass over one layout: every colliding item against walls, doors and each other. */
export function computeLayoutWarnings(doc: ProjectDoc, layoutId: Id, geometry: WallGeometry): Warning[] {
  const placements = Object.values(doc.placements).filter((p) => p.layoutId === layoutId);
  const doors: DoorSwing[] = [];
  for (const opening of Object.values(doc.openings)) {
    if (opening.type !== 'door' || opening.status !== 'confirmed') continue;
    const wall = doc.walls[opening.wallId];
    if (wall && geometry.solids[wall.id]) doors.push(doorSwing(geometry, wall, opening));
  }
  return checkPlacements(buildCollisionWorld({ geometry, doors, placements }), placements);
}

/**
 * Groups warnings by placement. An item-item warning is listed on both items; on the second item it is the
 * mirrored copy, so every entry of `map.get(id)` has `placementId === id`.
 */
export function warningsByPlacement(ws: readonly Warning[]): Map<Id, Warning[]> {
  const map = new Map<Id, Warning[]>();
  const add = (id: Id, w: Warning): void => {
    const list = map.get(id);
    if (list) list.push(w);
    else map.set(id, [w]);
  };
  for (const w of ws) {
    add(w.placementId, w);
    if (w.kind === 'item-item') add(w.otherId, { ...w, placementId: w.otherId, otherId: w.placementId });
  }
  return map;
}
