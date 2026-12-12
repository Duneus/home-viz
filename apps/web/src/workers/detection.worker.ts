import type { RectPx } from '@hvm/domain';
import type { FromDetectionWorker, ToDetectionWorker } from '../detection/protocol';
import { handleRun } from '../detection/workerCore';

declare const self: DedicatedWorkerGlobalScope;

/** The decoded plan, kept for re-runs of the same raster (a re-run only changes parameters). One entry bounds memory. */
let cached: { url: string; bitmap: ImageBitmap } | null = null;

async function bitmapOf(url: string): Promise<ImageBitmap> {
  if (cached?.url === url) return cached.bitmap;
  cached?.bitmap.close();
  cached = null;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const bitmap = await createImageBitmap(await res.blob());
  cached = { url, bitmap };
  return bitmap;
}

/** Decode in the worker (R-15): fetch -> bitmap -> draw only the ROI into an OffscreenCanvas -> pixels. */
async function decodeRoi(url: string, roi: RectPx) {
  const bitmap = await bitmapOf(url);
  const x = Math.min(Math.max(0, Math.floor(roi.x)), bitmap.width - 1);
  const y = Math.min(Math.max(0, Math.floor(roi.y)), bitmap.height - 1);
  const width = Math.max(1, Math.min(Math.ceil(roi.x + roi.width), bitmap.width) - x);
  const height = Math.max(1, Math.min(Math.ceil(roi.y + roi.height), bitmap.height) - y);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, -x, -y);
  const data = ctx.getImageData(0, 0, width, height);
  return { image: { width, height, data: data.data }, roi: { x, y, width, height } };
}

async function makeBitmap(rgba: Uint8ClampedArray, width: number, height: number): Promise<ImageBitmap> {
  // The buffer is freshly built by `maskToRgba`, so the cast to a plain ArrayBuffer view is safe.
  return createImageBitmap(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height));
}

self.onmessage = (event: MessageEvent<ToDetectionWorker>) => {
  void handleRun(event.data, {
    decodeRoi,
    makeBitmap,
    post: (message: FromDetectionWorker, transfer) => self.postMessage(message, { transfer: transfer ?? [] }),
  });
};
