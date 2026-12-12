import type { Id, Placement } from '@hvm/domain';
import type { Ray3 } from './types';

/**
 * Ray vs each placement's oriented W x D x H box (Furnish step, items only, R-56). WP-50 implements it.
 * Scaffold: picks nothing.
 */
export function pickPlacement(_ray: Ray3, _placements: readonly Placement[]): Id | null {
  return null;
}
