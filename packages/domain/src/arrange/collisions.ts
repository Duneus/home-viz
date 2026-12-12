import { notImplemented } from '../model/errors';
import type { Id, Placement } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import type { DoorSwing } from '../walls/openingFit';

const WP = 'WP-07';

export const COLLISION_EPS_CM = 0.5;
export type WarningKind = 'item-item' | 'item-wall' | 'blocks-door';
export interface Warning {
  kind: WarningKind;
  placementId: Id;
  otherId: Id;
  depthCm: number;
}
/** Opaque: arrays of blockers, door sectors and static items with precomputed AABBs. WP-07 defines the fields. */
export interface CollisionWorld {
  readonly __collisionWorld: true;
}

export const buildCollisionWorld: (args: {
  geometry: WallGeometry;
  doors: DoorSwing[];
  placements: readonly Placement[];
  exclude?: ReadonlySet<Id>;
}) => CollisionWorld = () => notImplemented('buildCollisionWorld', WP);

/** <= 4 ms for 1-20 subjects at 200 items. */
export const checkPlacements: (world: CollisionWorld, subjects: readonly Placement[]) => Warning[] = () =>
  notImplemented('checkPlacements', WP);
