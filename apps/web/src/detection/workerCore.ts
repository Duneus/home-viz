import { type DetectionResult, type Mask, type RgbaImage, runDetection, type WorkToWorld } from '@hvm/detection';
import type { RectPx } from '@hvm/domain';
import { createProgressMapper } from './progress';
import type { FromDetectionWorker, ToDetectionWorker } from './protocol';

/** The browser-only parts of the worker, injected so the run logic is testable in Node. */
export interface WorkerDeps {
  /** Fetch + decode the raster (cached per URL) and crop `roi`, which is clamped to the image first. */
  decodeRoi(url: string, roi: RectPx): Promise<{ image: RgbaImage; roi: RectPx }>;
  /** RGBA pixels -> bitmap (transferred to the main thread). */
  makeBitmap(rgba: Uint8ClampedArray, width: number, height: number): Promise<ImageBitmap>;
  post(message: FromDetectionWorker, transfer?: Transferable[]): void;
}

/** The "show what the detector sees" tint: wall pixels magenta at 60 %, everything else transparent. */
export const MASK_RGBA = [214, 51, 108, 153] as const;

/** Coloured RGBA for a 0/1 mask (the preview that is transferred instead of a 16 MP array copy). */
export function maskToRgba(mask: Mask): Uint8ClampedArray {
  const out = new Uint8ClampedArray(mask.width * mask.height * 4);
  const [r, g, b, a] = MASK_RGBA;
  for (let i = 0, o = 0; i < mask.data.length; i++, o += 4) {
    if (mask.data[i]) {
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * One detection request (A§7.10): decode the ROI, run the pipeline with progress, post the result (the mask only as
 * a coloured bitmap, transferred). Never throws: failures are posted as `error` messages.
 */
export async function handleRun(msg: ToDetectionWorker, deps: WorkerDeps): Promise<void> {
  const { runId } = msg;
  let decoded: { image: RgbaImage; roi: RectPx };
  try {
    decoded = await deps.decodeRoi(msg.rasterUrl, msg.params.roiPx);
  } catch (e) {
    deps.post({ type: 'error', runId, reason: 'raster-unreadable', message: messageOf(e) });
    return;
  }
  try {
    const mapProgress = createProgressMapper();
    deps.post({ type: 'progress', runId, stage: 'resample', fraction: 0 });
    const result = runDetection(
      {
        roiImage: decoded.image,
        cmPerPx: msg.cmPerPx,
        params: { ...msg.params, roiPx: decoded.roi },
        existing: msg.existing,
      },
      {
        onProgress: (stage, fraction) =>
          deps.post({ type: 'progress', runId, stage, fraction: mapProgress(stage, fraction) }),
      },
    );
    const { mask, ...rest } = result as DetectionResult;
    let maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null = null;
    if (msg.wantMask && mask) {
      const bitmap = await deps.makeBitmap(maskToRgba(mask.image), mask.image.width, mask.image.height);
      maskPreview = { bitmap, toWorld: mask.toWorld };
    }
    deps.post({ type: 'result', runId, result: rest, maskPreview }, maskPreview ? [maskPreview.bitmap] : []);
  } catch (e) {
    deps.post({ type: 'error', runId, reason: 'internal', message: messageOf(e) });
  }
}
