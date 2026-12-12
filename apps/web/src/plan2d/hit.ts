import { type EndRef, type Id, notImplemented, type Vec2 } from '@hvm/domain';
import type { PlanRenderInput } from './types';

export type Hit =
  | { kind: 'wall-endpoint'; ref: EndRef }
  | { kind: 'wall'; wallId: Id }
  | { kind: 'opening'; openingId: Id; part: 'body' | 'start' | 'end' }
  | { kind: 'item'; placementId: Id }
  | { kind: 'item-rotate'; placementId: Id }
  | { kind: 'proposal-wall'; tempId: string };

/**
 * Pure. Priority: handles (wall endpoints, opening ends, item rotation handle) -> items (top-most by sortIndex)
 * -> openings -> walls (point in piece/outline or within tolerance). Step filtering per R-27.
 */
export const hitTest: (world: Vec2, tolCm: number, input: PlanRenderInput) => Hit | null = () =>
  notImplemented('hitTest', 'WP-10b');
