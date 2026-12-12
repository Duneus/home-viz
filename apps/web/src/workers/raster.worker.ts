import type { FromRasterWorker, ToRasterWorker } from './raster.protocol';
import { handleLoad } from './rasterLoad';
import { handlePrepare } from './rasterPrepare';

declare const self: DedicatedWorkerGlobalScope;

/** WP-10b owns this file. Scaffold: routes requests to the two handlers; errors become `error` replies. */
self.onmessage = async (event: MessageEvent<ToRasterWorker>) => {
  const msg = event.data;
  try {
    const reply: FromRasterWorker = msg.type === 'prepare' ? await handlePrepare(msg) : await handleLoad(msg);
    self.postMessage(reply);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const error: FromRasterWorker = { type: 'error', reqId: msg.reqId, code: 'decode-failed', message };
    self.postMessage(error);
  }
};
