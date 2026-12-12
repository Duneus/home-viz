import type { FromRasterWorker, PrepareReply } from '../workers/raster.protocol';
import { ImportError } from './planImport';

export const UNREADABLE_IMAGE = "This image couldn't be read.";

/**
 * Runs the raster worker's `prepare` (decode, EXIF orientation, downscale, thumbnail) on a worker of its own, so a
 * broken or huge image can never disturb the plan view's loader. The worker is terminated afterwards.
 */
export function prepareImageInWorker(file: File, reencode: boolean): Promise<PrepareReply> {
  const worker = new Worker(new URL('../workers/raster.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<PrepareReply>((resolve, reject) => {
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (event: MessageEvent<FromRasterWorker>) => {
      const reply = event.data;
      if (reply.type === 'prepared') return finish(() => resolve(reply));
      finish(() => reject(new ImportError('unreadable', UNREADABLE_IMAGE)));
    };
    worker.onerror = () => finish(() => reject(new ImportError('unreadable', UNREADABLE_IMAGE)));
    worker.postMessage({ type: 'prepare', reqId: 1, file, reencode });
  });
}
