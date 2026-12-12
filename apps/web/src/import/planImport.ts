import {
  IMAGE_LIMITS,
  type PlanFileDto,
  type PlanUploadMeta,
  readImageHeader,
  type SniffedKind,
  sniff,
} from '@hvm/shared';
import { ApiError, describeError } from '../api/client';
import { startRasterLoad } from '../store/rasterLoader';
import type { AppStoreApi } from '../store/store';
import type { PrepareReply } from '../workers/raster.protocol';
import type { PdfPageImage } from './pdf';

/**
 * Plan import (R-06-R-08, A§7.7), without any UI: look at the file's first bytes, prepare the working raster (image
 * worker or pdf.js), build the multipart body, and put the uploaded plan into the store.
 */

export type ImportErrorCode =
  | 'unsupported'
  | 'mismatch'
  | 'too-large'
  | 'too-many-pixels'
  | 'unreadable'
  | 'encrypted-pdf'
  | 'empty-pdf';

/** A file that cannot become a plan. `message` is shown to the user as is. */
export class ImportError extends Error {
  override readonly name = 'ImportError';
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const SUPPORTED_FORMATS_TEXT = 'PNG, JPG, WebP or PDF';
/** The `accept` list of the file pickers. */
export const PLAN_FILE_ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf';

export type PlanKind = 'png' | 'jpeg' | 'webp' | 'pdf';

const EXTENSIONS: Record<PlanKind, readonly string[]> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg', 'jpe', 'jfif'],
  webp: ['webp'],
  pdf: ['pdf'],
};
const KIND_LABEL: Record<PlanKind, string> = {
  png: 'a PNG image',
  jpeg: 'a JPEG image',
  webp: 'a WebP image',
  pdf: 'a PDF',
};

const isPlanKind = (kind: SniffedKind): kind is PlanKind =>
  kind === 'png' || kind === 'jpeg' || kind === 'webp' || kind === 'pdf';

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface PlanInspection {
  kind: PlanKind;
  sizeBytes: number;
  /** Images only: the size a viewer shows (EXIF orientation applied). */
  widthPx: number | null;
  heightPx: number | null;
  /** 1 = upright. JPEG only. */
  exifOrientation: number;
}

/** Name without its extension, for the project that Home creates from a dropped plan. */
export function projectNameFor(fileName: string): string {
  const base = fileName.replace(/\.[^./\\]+$/, '').trim();
  return (base || 'Floor plan').slice(0, 80);
}

/**
 * Cheap checks before anything is decoded, uploaded or created: size limit, magic bytes, a matching extension, a
 * readable image header and the 150 MP cap (R-07). Throws `ImportError`.
 */
export async function inspectPlanFile(file: File): Promise<PlanInspection> {
  if (file.size > IMAGE_LIMITS.maxBytes) {
    throw new ImportError(
      'too-large',
      `This file is ${formatBytes(file.size)}. Plans can be at most ${formatBytes(IMAGE_LIMITS.maxBytes)}.`,
    );
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const kind = sniff(head);
  if (!isPlanKind(kind)) {
    throw new ImportError(
      'unsupported',
      file.size === 0
        ? `"${file.name}" is empty.`
        : `"${file.name}" isn't a supported plan file. Use a ${SUPPORTED_FORMATS_TEXT} file.`,
    );
  }
  const dot = file.name.lastIndexOf('.');
  const extension = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  if (extension && !EXTENSIONS[kind].includes(extension)) {
    throw new ImportError(
      'mismatch',
      `"${file.name}" ends in .${extension} but is really ${KIND_LABEL[kind]}. Rename it or choose another file.`,
    );
  }
  if (kind === 'pdf') return { kind, sizeBytes: file.size, widthPx: null, heightPx: null, exifOrientation: 1 };

  const read = async (offset: number, length: number) =>
    new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  const header = await readImageHeader(read, file.size, kind);
  if (!header) throw new ImportError('unreadable', "This image couldn't be read.");
  if (header.width * header.height > IMAGE_LIMITS.maxPixels) {
    const megapixels = Math.round((header.width * header.height) / 1e6);
    throw new ImportError(
      'too-many-pixels',
      `This image is ${header.width} × ${header.height} px (${megapixels} megapixels). The limit is ${IMAGE_LIMITS.maxPixels / 1e6} megapixels.`,
    );
  }
  return {
    kind,
    sizeBytes: file.size,
    widthPx: header.width,
    heightPx: header.height,
    exifOrientation: header.exifOrientation,
  };
}

export interface PreparedPlan {
  original: File;
  meta: PlanUploadMeta;
  /** The working raster as PNG; null when the original file itself is the raster. */
  raster: Blob | null;
  thumb: Blob;
  /** Small decoded copy of the plan (images only), for the progress card. */
  preview: ImageBitmap | null;
}

export interface PrepareDeps {
  /** The raster worker's `prepare` (images). */
  prepareImage(file: File, reencode: boolean): Promise<PrepareReply>;
  /** pdf.js first page. */
  rasterizePdf(file: File): Promise<PdfPageImage>;
}

/** Builds everything the upload needs from `file`; nothing is stored yet. */
export async function preparePlan(file: File, inspection: PlanInspection, deps: PrepareDeps): Promise<PreparedPlan> {
  if (inspection.kind === 'pdf') {
    const page = await deps.rasterizePdf(file);
    return {
      original: file,
      raster: page.rasterPng,
      thumb: page.thumbPng,
      preview: null,
      meta: {
        widthPx: page.widthPx,
        heightPx: page.heightPx,
        originalWidthPx: page.widthPx,
        originalHeightPx: page.heightPx,
        pdfPageCount: page.pageCount,
        downscaled: false,
      },
    };
  }
  const reply = await deps.prepareImage(file, inspection.exifOrientation !== 1);
  return {
    original: file,
    raster: reply.rasterPng,
    thumb: reply.thumbPng,
    preview: reply.preview,
    meta: {
      widthPx: reply.widthPx,
      heightPx: reply.heightPx,
      originalWidthPx: reply.originalWidthPx,
      originalHeightPx: reply.originalHeightPx,
      pdfPageCount: null,
      downscaled: reply.downscaled,
    },
  };
}

/** The multipart body of `POST /api/projects/:id/plan`: `meta` first, then the files (A§8.6). */
export function buildUploadForm(plan: PreparedPlan): FormData {
  const form = new FormData();
  form.append('meta', JSON.stringify(plan.meta));
  form.append('original', plan.original, plan.original.name);
  if (plan.raster) form.append('raster', plan.raster, 'raster.png');
  form.append('thumb', plan.thumb, 'thumb.png');
  return form;
}

/** What the user should know about a freshly imported plan (R-07, R-08). */
export function importNotices(plan: PlanFileDto): { text: string; warning: boolean }[] {
  const notices: { text: string; warning: boolean }[] = [];
  if (plan.pdfPageCount !== null && plan.pdfPageCount > 1) {
    notices.push({ text: `Using page 1 of ${plan.pdfPageCount}.`, warning: false });
  }
  if (plan.downscaled) {
    notices.push({
      text: `The image is ${plan.originalWidthPx} × ${plan.originalHeightPx} px, so the working copy was reduced to ${plan.widthPx} × ${plan.heightPx} px. Your original is kept.`,
      warning: false,
    });
  }
  if (Math.max(plan.widthPx, plan.heightPx) < IMAGE_LIMITS.lowResSide) {
    notices.push({ text: 'Low resolution: detecting walls may be unreliable.', warning: true });
  }
  return notices;
}

/** One sentence for a failed import or upload. */
export function describeImportFailure(e: unknown): string {
  if (e instanceof ImportError) return e.message;
  if (e instanceof ApiError) {
    if (e.isUnreachable) return "Can't reach the local server. Nothing was uploaded.";
    if (e.status === 413) return 'The server refused this file because it is too large.';
    return e.message;
  }
  return describeError(e);
}

/** Puts an uploaded plan into the open project: shows it fitted and, until the scale is set, starts calibration. */
export function commitPlan(store: AppStoreApi, plan: PlanFileDto): void {
  const s = store.getState();
  s.setPlan(plan);
  s.setCamera2D(null);
  s.setDetectionUi({
    draftParams: { ...s.detectionUi.draftParams, roiPx: { x: 0, y: 0, width: plan.widthPx, height: plan.heightPx } },
  });
  void startRasterLoad(store);
  if (s.doc.calibration === null) s.setTool('calibrate');
}

/** What "Import plan" does: opens the file picker of the mounted import flow. */
let openPicker: (() => void) | null = null;

export function registerPlanPicker(open: () => void): () => void {
  openPicker = open;
  return () => {
    if (openPicker === open) openPicker = null;
  };
}

/** True when a picker was opened. */
export function openPlanPicker(): boolean {
  if (!openPicker) return false;
  openPicker();
  return true;
}
