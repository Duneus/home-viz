import type { FromRasterWorker, ToRasterWorker } from './raster.protocol';
import { handleLoad, RasterLoadError, transferListOf } from './rasterLoad';
import { handlePrepare } from './rasterPrepare';

declare const self: DedicatedWorkerGlobalScope;

/** Routes requests to the two handlers (`load`: WP-10b, `prepare`: WP-10c); bitmaps are transferred, errors become replies. */
self.onmessage = async (event: MessageEvent<ToRasterWorker>) => {
  const msg = event.data;
  try {
    const reply: FromRasterWorker = msg.type === 'prepare' ? await handlePrepare(msg) : await handleLoad(msg);
    self.postMessage(reply, { transfer: transferListOf(reply) });
  } catch (e) {
    const code = e instanceof RasterLoadError ? e.code : 'decode-failed';
    const message = e instanceof Error ? e.message : String(e);
    const error: FromRasterWorker = { type: 'error', reqId: msg.reqId, code, message };
    self.postMessage(error);
  }
};
