import type { Id } from '@hvm/domain';
import type { Ray3 } from './types';

export interface FloorDragHandlers {
  /** Pointer down on an item: disables OrbitControls, keeps the grab offset. */
  onItemPointerDown(placementId: Id, ray: Ray3, mods: { alt: boolean; shift: boolean }): void;
  onPointerMove(ray: Ray3, mods: { alt: boolean; shift: boolean }): void;
  onPointerUp(): void;
  cancel(): void;
}

const NOOP_HANDLERS: FloorDragHandlers = {
  onItemPointerDown() {},
  onPointerMove() {},
  onPointerUp() {},
  cancel() {},
};

/**
 * Drag items on the floor in 3D, feeding the shared itemDrag gesture so 2D shows the distance labels (R-54).
 * WP-50 implements it. Scaffold: no-op handlers.
 */
export function useFloorDrag(): FloorDragHandlers {
  return NOOP_HANDLERS;
}
