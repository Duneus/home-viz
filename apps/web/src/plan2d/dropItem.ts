import type { Id } from '@hvm/domain';
import { decodeItemDrag } from '../editor/actions/itemSpecs';
import { placeSpec } from '../editor/actions/placeItem';
import type { AppStoreApi } from '../store/store';
import type { Viewport } from './viewport';

export interface PlanDropContext {
  store: AppStoreApi;
  viewport: Viewport;
  layoutId: Id | null;
}

/** Why a drop is refused, or null when items can be placed now (Furnish step with a scale, R-14/R-27). */
export function dropRefusal(store: AppStoreApi): string | null {
  const s = store.getState();
  if (s.view.step !== 'furnish') return 'Switch to Furnish to add items.';
  if (s.doc.calibration === null) return 'Set the scale first.';
  return null;
}

/**
 * 2D drop for R-33 (drag from the Items panel onto the canvas); called by PlanView on `drop`. The item's centre
 * lands under the pointer, as one history step ("Add <name>"). Anything that is not an item drag is ignored.
 */
export function handlePlanDrop(e: DragEvent, ctx: PlanDropContext): void {
  const payload = decodeItemDrag(e.dataTransfer);
  if (!payload) return;
  const refusal = dropRefusal(ctx.store);
  if (refusal) {
    ctx.store.getState().pushToast({ kind: 'info', text: refusal });
    return;
  }
  // The plan view's root and its canvases have the same box; the drop target is one of them (or an overlay on top).
  const target = e.target as Element | null;
  const root = target?.closest?.('[data-testid^="plan-view"]') ?? target;
  const rect = root?.getBoundingClientRect();
  if (!rect) return;
  const world = ctx.viewport.screenToWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  placeSpec(ctx.store, payload.spec, { at: world, libraryItemId: payload.libraryItemId });
}
