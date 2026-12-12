import type { PlanFileDto } from '@hvm/shared';
import { releaseRaster } from './sessionSlice';
import type { AppStoreApi, RasterHandle } from './store';

/** Decodes the working raster (worker, bitmaps, overview, texture). Implemented by the plan view (WP-10b, S1). */
export type RasterLoader = (plan: PlanFileDto, signal: AbortSignal) => Promise<RasterHandle>;

let loader: RasterLoader | null = null;

/** Called once by the plan view's module. Returns the function that unregisters it. */
export function registerRasterLoader(next: RasterLoader): () => void {
  loader = next;
  return () => {
    if (loader === next) loader = null;
  };
}

const controllers = new WeakMap<AppStoreApi, AbortController>();

/**
 * Loads the raster of `store`'s plan: `rasterStatus` 'loading' -> 'ready', or 'missing' if the loader fails (R-06
 * placeholders). Called by `loadProject`, and by the import flow after it has set a new plan. Without a registered
 * loader the status stays 'loading'. A newer call or `cancelRasterLoad` supersedes a running one.
 */
export async function startRasterLoad(store: AppStoreApi): Promise<void> {
  cancelRasterLoad(store);
  const plan = store.getState().plan;
  if (!plan) return store.getState().setRaster(null, 'none');
  store.getState().setRaster(null, 'loading');
  if (!loader) return;
  const controller = new AbortController();
  controllers.set(store, controller);
  try {
    const raster = await loader(plan, controller.signal);
    if (controller.signal.aborted) return releaseRaster(raster);
    store.getState().setRaster(raster, 'ready');
  } catch {
    if (!controller.signal.aborted) store.getState().setRaster(null, 'missing');
  }
}

export function cancelRasterLoad(store: AppStoreApi): void {
  controllers.get(store)?.abort();
  controllers.delete(store);
}
