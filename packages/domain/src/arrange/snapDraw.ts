import { notImplemented } from '../model/errors';
import type { Id, Vec2, Wall } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import type { EndRef } from '../walls/topology';

/** Wall drawing snap (R-22). */
export interface DrawSnapInput {
  point: Vec2;
  anchor: Vec2 | null; // anchor = previous chain vertex
  walls: Record<Id, Wall>;
  geometry: WallGeometry;
  dominantAngleDeg: number;
  toleranceCm: number;
  enabled: boolean; // enabled=false when Alt
}
export type DrawSnapTarget =
  | { kind: 'endpoint'; ref: EndRef }
  | { kind: 'centreline'; wallId: Id; sCm: number }
  | { kind: 'angle'; angleDeg: number };

/** Priority endpoint > centre-line > angle (dominant + k*45 deg within +-5 deg). */
export const snapDrawPoint: (i: DrawSnapInput) => { point: Vec2; target: DrawSnapTarget | null } = () =>
  notImplemented('snapDrawPoint', 'WP-06');
