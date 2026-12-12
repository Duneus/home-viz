import type { Id } from '@hvm/domain';
import type { AppStoreApi } from '../store/store';
import type { Viewport } from './viewport';

export interface PlanDropContext {
  store: AppStoreApi;
  viewport: Viewport;
  layoutId: Id | null;
}

/**
 * 2D drop for R-33 (drag from the Items panel onto the canvas); called by PlanView on `drop`. WP-30 implements it.
 * Scaffold: no-op, nothing can be dragged yet.
 */
export function handlePlanDrop(_e: DragEvent, _ctx: PlanDropContext): void {}
