import type { Id } from '@hvm/domain';

export interface BoundsBadgeProps {
  placementId: Id;
}

/**
 * The "model bounds changed" badge of A§7.9 was cut in the final review (the bbox re-check is gold-plating): the
 * template is always normalised from the box measured on load. The PlacementInspector still mounts this component,
 * so it stays as a no-op until that call site is removed.
 */
export function BoundsBadge(_props: BoundsBadgeProps) {
  return null;
}
