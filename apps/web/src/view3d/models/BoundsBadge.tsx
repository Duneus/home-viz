import type { Id } from '@hvm/domain';

export interface BoundsBadgeProps {
  placementId: Id;
}

/**
 * "Model bounds changed" badge shown in the PlacementInspector when the recomputed oriented box differs from the
 * stored orientedBBoxM by more than 1 % (A§7.9). WP-41 implements it; renders nothing until then.
 */
export function BoundsBadge(_props: BoundsBadgeProps) {
  return null;
}
