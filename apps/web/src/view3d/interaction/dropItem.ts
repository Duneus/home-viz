import type { Id, Vec2 } from '@hvm/domain';
import { WORLD_EXTENT_CM } from '@hvm/domain';
import { decodeItemDrag } from '../../editor/actions/itemSpecs';
import { placeSpec } from '../../editor/actions/placeItem';
import { dropRefusal } from '../../plan2d/dropItem';
import type { AppStoreApi } from '../../store/store';
import type { Ray3 } from './types';

/**
 * Where a pick ray meets the floor (y = 0), as plan cm: x -> x, z -> y (A§7.8: plan (x, y) cm = (x/100, elev/100, y/100) m).
 * Null for a ray that never reaches the floor (looking at or above the horizon) or lands outside the supported world.
 */
export function floorPointOfRay(ray: Ray3): Vec2 | null {
  const [ox, oy, oz] = ray.origin;
  const [dx, dy, dz] = ray.dir;
  if (!(dy < -1e-6)) return null;
  const t = -oy / dy;
  if (t < 0) return null;
  const point = { x: (ox + dx * t) * 100, y: (oz + dz * t) * 100 };
  return Math.abs(point.x) <= WORLD_EXTENT_CM && Math.abs(point.y) <= WORLD_EXTENT_CM ? point : null;
}

/**
 * 3D drop for R-33 (drag from the Items panel onto the canvas, a Should): the item's centre lands where the pointer
 * ray meets the floor, as one history step. The Items panel's "Add" and the 2D drop cover R-33 without this.
 */
export function handleSceneDrop(e: DragEvent, ctx: { store: AppStoreApi; ray: Ray3; layoutId: Id | null }): void {
  const payload = decodeItemDrag(e.dataTransfer);
  if (!payload) return;
  const refusal = dropRefusal(ctx.store);
  if (refusal) {
    ctx.store.getState().pushToast({ kind: 'info', text: refusal });
    return;
  }
  const at = floorPointOfRay(ctx.ray);
  if (!at) {
    ctx.store.getState().pushToast({ kind: 'info', text: 'Drop the item onto the floor.' });
    return;
  }
  placeSpec(ctx.store, payload.spec, { at, libraryItemId: payload.libraryItemId });
}
