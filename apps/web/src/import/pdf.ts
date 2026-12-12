import { IMAGE_LIMITS } from '@hvm/shared';
import { ImportError } from './planImport';

/**
 * R-08: page 1 of a PDF, rasterized in the browser. pdf.js is loaded on demand (it is large) and only ever imported
 * here: Node tests must not import `pdfjs-dist` (A§1.1), so everything they need lives in the pure helpers.
 */

export const PDF_PASSWORD_MESSAGE = "Password-protected PDFs aren't supported. Export the page as an image instead.";
export const PDF_UNREADABLE_MESSAGE = "This PDF couldn't be read.";
export const PDF_EMPTY_MESSAGE = 'This PDF has no pages. Export the plan as an image instead.';

/** CSS px per PDF point at `dpi`: PDF user space is 72 units per inch. */
const scaleForDpi = (dpi: number): number => dpi / 72;

/** R-08: 300 DPI, but never more than 6000 px on the longest side. */
export function pdfRenderScale(pageWidthPt: number, pageHeightPt: number): number {
  const wanted = scaleForDpi(IMAGE_LIMITS.pdfDpi);
  const longest = Math.max(pageWidthPt, pageHeightPt) * wanted;
  return longest > IMAGE_LIMITS.pdfMaxSide ? (wanted * IMAGE_LIMITS.pdfMaxSide) / longest : wanted;
}

/** pdf.js errors are matched by `name` (their classes are not importable in Node tests). */
export function pdfErrorMessage(e: unknown): string {
  const name = typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
  return name === 'PasswordException' ? PDF_PASSWORD_MESSAGE : PDF_UNREADABLE_MESSAGE;
}

export interface PdfPageImage {
  rasterPng: Blob;
  thumbPng: Blob;
  widthPx: number;
  heightPx: number;
  pageCount: number;
}

const toPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The page could not be encoded'))), 'image/png'),
  );

function thumbnailCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const scale = Math.min(1, IMAGE_LIMITS.thumbMaxSide / Math.max(source.width, source.height));
  const thumb = document.createElement('canvas');
  thumb.width = Math.max(1, Math.round(source.width * scale));
  thumb.height = Math.max(1, Math.round(source.height * scale));
  const ctx = thumb.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas is available');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, thumb.width, thumb.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, thumb.width, thumb.height);
  return thumb;
}

/** Renders page 1 at min(300 DPI, 6000 px) on white; throws `ImportError` for encrypted, empty and broken files. */
export async function rasterizePdfFirstPage(file: Blob): Promise<PdfPageImage> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    wasmUrl: '/vendor/pdfjs/wasm/',
    iccUrl: '/vendor/pdfjs/iccs/',
  });
  try {
    const doc = await task.promise;
    try {
      if (doc.numPages < 1) throw new ImportError('empty-pdf', PDF_EMPTY_MESSAGE);
      const page = await doc.getPage(1);
      const [x0, y0, x1, y1] = page.view;
      const width = (x1 ?? 0) - (x0 ?? 0);
      const height = (y1 ?? 0) - (y0 ?? 0);
      if (!(width > 0 && height > 0)) throw new ImportError('unreadable', PDF_UNREADABLE_MESSAGE);
      const viewport = page.getViewport({ scale: pdfRenderScale(width, height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const [rasterPng, thumbPng] = await Promise.all([toPng(canvas), toPng(thumbnailCanvas(canvas))]);
      page.cleanup();
      return { rasterPng, thumbPng, widthPx: canvas.width, heightPx: canvas.height, pageCount: doc.numPages };
    } finally {
      await doc.destroy();
    }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    const message = pdfErrorMessage(e);
    throw new ImportError(message === PDF_PASSWORD_MESSAGE ? 'encrypted-pdf' : 'unreadable', message);
  }
}
