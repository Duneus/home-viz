import { IMAGE_LIMITS, type PlanFileDto } from '@hvm/shared';
import { registerRasterLoader } from '../../store/rasterLoader';
import type { RasterHandle } from '../../store/store';
import type { FromRasterWorker, LoadReply } from '../../workers/raster.protocol';
import { transferListOf } from '../../workers/rasterLoad';

/**
 * Spike S1 (see docs/handoffs/WP-10b.md): one full-resolution bitmap is the default. Set to true to make the worker
 * cut the raster into 2048 px tiles (the raster layer draws both shapes).
 */
export const RASTER_TILED = false;

interface Pending {
  resolve(reply: LoadReply): void;
  reject(error: Error): void;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

/** The shared raster worker (created on first use). WP-10c's `prepare` requests use the same worker. */
export function getRasterWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('../../workers/raster.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (event: MessageEvent<FromRasterWorker>) => {
    const reply = event.data;
    const entry = pending.get(reply.reqId);
    if (!entry) {
      for (const bitmap of transferListOf(reply)) bitmap.close(); // nobody is waiting any more
      return;
    }
    pending.delete(reply.reqId);
    if (reply.type === 'loaded') entry.resolve(reply);
    else if (reply.type === 'error') entry.reject(new Error(`${reply.code}: ${reply.message}`));
    else entry.reject(new Error('unexpected reply from the raster worker'));
  };
  w.onerror = (event) => {
    const error = new Error(event.message || 'The raster worker failed');
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    w.terminate();
    if (worker === w) worker = null;
  };
  worker = w;
  return w;
}

/** WebGL's texture limit when a context can be made (the 3D texture must fit), else the default 4096. */
export function probeMaxTextureSize(): number {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const max = gl?.getParameter(gl.MAX_TEXTURE_SIZE);
    if (typeof max === 'number' && max > 0) return Math.min(IMAGE_LIMITS.defaultMaxTextureSize, max);
  } catch {
    // no WebGL: the default is fine
  }
  return IMAGE_LIMITS.defaultMaxTextureSize;
}

/** The `RasterLoader` of the store: decodes the plan's working raster off the main thread. */
export function loadRaster(plan: PlanFileDto, signal: AbortSignal): Promise<RasterHandle> {
  const reqId = ++seq;
  return new Promise<RasterHandle>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
    pending.set(reqId, {
      resolve: ({ widthPx, heightPx, full, overview, texture }) =>
        resolve({ widthPx, heightPx, full, overview, texture }),
      reject,
    });
    signal.addEventListener(
      'abort',
      () => {
        // The reply, when it comes, finds no entry and closes its bitmaps.
        pending.delete(reqId);
        reject(new DOMException('aborted', 'AbortError'));
      },
      { once: true },
    );
    getRasterWorker().postMessage({
      type: 'load',
      reqId,
      url: plan.rasterUrl,
      maxTextureSize: probeMaxTextureSize(),
      tiled: RASTER_TILED,
    });
  });
}

/** Registers the loader with the store (the plan view's module calls this at init). */
export const registerPlanRasterLoader = (): (() => void) => registerRasterLoader(loadRaster);
