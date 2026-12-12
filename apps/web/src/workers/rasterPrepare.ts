import { IMAGE_LIMITS } from '@hvm/shared';
import type { PrepareReply, PrepareRequest } from './raster.protocol';
import { fitMaxSide, RasterLoadError } from './rasterLoad';

/** Longest side of the preview bitmap handed back to the page. */
export const PREVIEW_MAX_SIDE = 1024;

export interface PreparePlan {
  /** Size of the working raster. */
  width: number;
  height: number;
  /** Longer than 8000 px: the working raster is a downscaled copy (R-07). */
  downscaled: boolean;
  /** The working raster must be encoded to a new PNG (downscaled, or EXIF orientation had to be applied). */
  encode: boolean;
}

/** What `handlePrepare` does for an image of `width` x `height` px (after EXIF orientation). */
export function planPrepare(width: number, height: number, reencode: boolean): PreparePlan {
  const target = fitMaxSide(width, height, IMAGE_LIMITS.workingMaxSide);
  const downscaled = target.scale < 1;
  return { width: target.width, height: target.height, downscaled, encode: downscaled || reencode };
}

type Surface = OffscreenCanvasRenderingContext2D;

/** PNG of `source` drawn at `width` x `height` on a white background (plans are drawn on paper). */
async function encodePng(source: ImageBitmap, width: number, height: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d') as Surface | null;
  if (!ctx) throw new RasterLoadError('decode-failed', 'No 2D canvas is available in the worker');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.convertToBlob({ type: 'image/png' });
}

const resized = (source: ImageBitmap, width: number, height: number): Promise<ImageBitmap> =>
  createImageBitmap(source, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });

/**
 * R-06/R-07: decodes a dropped image in the worker (EXIF orientation applied), downscales it to the 8000 px working
 * raster when needed and encodes it as PNG (`rasterPng`; null when the original file can serve as the raster), makes the
 * Home thumbnail (<= 400 px) and a preview bitmap for the page.
 */
export async function handlePrepare(req: PrepareRequest): Promise<PrepareReply> {
  let source: ImageBitmap;
  try {
    source = await createImageBitmap(req.file, { imageOrientation: 'from-image' });
  } catch (e) {
    throw new RasterLoadError('decode-failed', e instanceof Error ? e.message : String(e));
  }
  const closeAll: ImageBitmap[] = [source];
  try {
    const { width: originalWidthPx, height: originalHeightPx } = source;
    const plan = planPrepare(originalWidthPx, originalHeightPx, req.reencode);

    let rasterPng: Blob | null = null;
    let working = source;
    if (plan.encode) {
      if (plan.downscaled) {
        working = await resized(source, plan.width, plan.height);
        closeAll.push(working);
      }
      rasterPng = await encodePng(working, plan.width, plan.height);
    }

    const thumbSize = fitMaxSide(plan.width, plan.height, IMAGE_LIMITS.thumbMaxSide);
    const thumbSource = await resized(working, thumbSize.width, thumbSize.height);
    closeAll.push(thumbSource);
    const thumbPng = await encodePng(thumbSource, thumbSize.width, thumbSize.height);

    const previewSize = fitMaxSide(plan.width, plan.height, PREVIEW_MAX_SIDE);
    const preview = await resized(working, previewSize.width, previewSize.height);

    return {
      type: 'prepared',
      reqId: req.reqId,
      widthPx: plan.width,
      heightPx: plan.height,
      originalWidthPx,
      originalHeightPx,
      downscaled: plan.downscaled,
      rasterPng,
      thumbPng,
      preview,
    };
  } catch (e) {
    throw e instanceof RasterLoadError
      ? e
      : new RasterLoadError('decode-failed', e instanceof Error ? e.message : String(e));
  } finally {
    for (const bitmap of closeAll) bitmap.close();
  }
}
