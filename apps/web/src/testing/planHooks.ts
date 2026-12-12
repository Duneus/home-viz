import type { Camera2D, Vec2 } from '@hvm/domain';
import { type ClientPoint, registerTestHook } from './hooks';

export type PlanViewId = 'plan' | 'compareA' | 'compareB';

/** What the test hooks need from a mounted plan view. */
export interface PlanViewHandle {
  worldToClient(p: Vec2): ClientPoint | null;
  setCamera2D(cam: Camera2D): void;
}

const views = new Map<PlanViewId, PlanViewHandle>();
let mounted = 0;
let unregisterHooks: (() => void) | null = null;

/**
 * `worldToClient(view, p)` and `setCamera2D(cam)` (A§7.13). Every PlanView calls this on mount; the hooks are shared,
 * the handle says which view answers. Returns the function that unregisters the view (the hooks go with the last one).
 */
export function registerPlanHooks(id: PlanViewId, handle: PlanViewHandle): () => void {
  views.set(id, handle);
  if (mounted++ === 0) {
    const offs = [
      registerTestHook('worldToClient', (view, p) => views.get(view)?.worldToClient(p) ?? null),
      registerTestHook('setCamera2D', (cam) => views.get('plan')?.setCamera2D(cam)),
    ];
    unregisterHooks = () => {
      for (const off of offs) off();
    };
  }
  return () => {
    if (views.get(id) === handle) views.delete(id);
    if (--mounted === 0) {
      unregisterHooks?.();
      unregisterHooks = null;
    }
  };
}
