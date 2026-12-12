import type { RasterHandle } from '../store/store';

export type ToRasterWorker =
  | { type: 'prepare'; reqId: number; file: Blob; reencode: boolean }
  | {
      type: 'load';
      reqId: number;
      url: string;
      maxTextureSize: number; // IMAGE_LIMITS.defaultMaxTextureSize
      tiled: boolean; // false unless spike S1 says otherwise
    };

export type FromRasterWorker =
  | {
      type: 'prepared';
      reqId: number;
      widthPx: number;
      heightPx: number;
      originalWidthPx: number;
      originalHeightPx: number;
      downscaled: boolean;
      rasterPng: Blob | null;
      thumbPng: Blob;
      preview: ImageBitmap;
    }
  | {
      type: 'loaded';
      reqId: number;
      widthPx: number;
      heightPx: number;
      full: RasterHandle['full'];
      overview: { bitmap: ImageBitmap; scale: number };
      /** Created with imageOrientation: 'flipY' (A§7.8). */
      texture: { bitmap: ImageBitmap; scale: number };
    }
  | { type: 'error'; reqId: number; code: 'decode-failed' | 'fetch-failed'; message: string };
// ImageBitmaps are transferred (postMessage transfer list), never copied.

export type PrepareRequest = Extract<ToRasterWorker, { type: 'prepare' }>;
export type LoadRequest = Extract<ToRasterWorker, { type: 'load' }>;
export type PrepareReply = Extract<FromRasterWorker, { type: 'prepared' }>;
export type LoadReply = Extract<FromRasterWorker, { type: 'loaded' }>;
