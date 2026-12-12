import type { PlanFileDto } from '@hvm/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client';
import { PDF_PASSWORD_MESSAGE, PDF_UNREADABLE_MESSAGE, pdfErrorMessage, pdfRenderScale } from '../../src/import/pdf';
import {
  buildUploadForm,
  describeImportFailure,
  ImportError,
  importNotices,
  inspectPlanFile,
  openPlanPicker,
  type PrepareDeps,
  preparePlan,
  projectNameFor,
  registerPlanPicker,
} from '../../src/import/planImport';
import { startImportFromHome, takePendingImport } from '../../src/import/startImportFromHome';
import { planPrepare } from '../../src/workers/rasterPrepare';

/** PNG signature + IHDR for a `width` x `height` image, followed by `extra` bytes of body. */
function pngHeader(width: number, height: number, extra = 0): Uint8Array {
  const bytes = new Uint8Array(33 + extra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}
const fileOf = (bytes: Uint8Array | string, name: string): File => new File([bytes as BlobPart], name);
const pdfFile = (name = 'plan.pdf') => fileOf('%PDF-1.4\n%fake', name);

async function failure(promise: Promise<unknown>): Promise<ImportError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof ImportError) return e;
    throw e;
  }
  throw new Error('expected an ImportError');
}

describe('inspectPlanFile (R-06, R-07)', () => {
  it('accepts a PNG and reads its size from the header', async () => {
    expect(await inspectPlanFile(fileOf(pngHeader(1200, 800), 'flat.png'))).toMatchObject({
      kind: 'png',
      widthPx: 1200,
      heightPx: 800,
      exifOrientation: 1,
    });
  });

  it('accepts a PDF without reading it further', async () => {
    expect(await inspectPlanFile(pdfFile())).toMatchObject({ kind: 'pdf', widthPx: null });
  });

  it('rejects a text file renamed .png as unsupported and lists the formats', async () => {
    const e = await failure(inspectPlanFile(fileOf('hello, I am not an image', 'plan.png')));
    expect(e.code).toBe('unsupported');
    expect(e.message).toContain("isn't a supported plan file");
    expect(e.message).toContain('PNG, JPG, WebP or PDF');
  });

  it('rejects an empty file', async () => {
    expect((await failure(inspectPlanFile(fileOf('', 'plan.png')))).message).toContain('is empty');
  });

  it('rejects a name that contradicts the content', async () => {
    const e = await failure(inspectPlanFile(pdfFile('plan.png')));
    expect(e.code).toBe('mismatch');
    expect(e.message).toContain('.png');
    expect(e.message).toContain('PDF');
  });

  it('accepts a file name without extension', async () => {
    expect((await inspectPlanFile(fileOf(pngHeader(10, 10), 'plan'))).kind).toBe('png');
  });

  it('rejects a PNG whose header is cut off as unreadable', async () => {
    const e = await failure(inspectPlanFile(fileOf(pngHeader(10, 10).subarray(0, 20), 'cut.png')));
    expect(e.code).toBe('unreadable');
    expect(e.message).toBe("This image couldn't be read.");
  });

  it('rejects more than 150 megapixels from the header, showing the size', async () => {
    const e = await failure(inspectPlanFile(fileOf(pngHeader(20_000, 20_000), 'huge.png')));
    expect(e.code).toBe('too-many-pixels');
    expect(e.message).toContain('20000 × 20000');
    expect(e.message).toContain('400 megapixels');
    expect(e.message).toContain('150 megapixels');
  });

  it('accepts exactly 150 megapixels', async () => {
    expect((await inspectPlanFile(fileOf(pngHeader(15_000, 10_000), 'edge.png'))).widthPx).toBe(15_000);
  });

  it('rejects a file over 100 MB without reading it, showing its size', async () => {
    const big = { size: 130 * 1024 ** 2, name: 'scan.png', slice: () => new Blob([]) } as unknown as File;
    const e = await failure(inspectPlanFile(big));
    expect(e.code).toBe('too-large');
    expect(e.message).toContain('130.0 MB');
    expect(e.message).toContain('100.0 MB');
  });

  it('rejects other known formats such as a GLB', async () => {
    const glb = new Uint8Array(32);
    glb.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    expect((await failure(inspectPlanFile(fileOf(glb, 'model.glb')))).code).toBe('unsupported');
  });
});

describe('preparePlan and the upload body', () => {
  const reply = {
    type: 'prepared' as const,
    reqId: 1,
    widthPx: 8000,
    heightPx: 6000,
    originalWidthPx: 12_000,
    originalHeightPx: 9000,
    downscaled: true,
    rasterPng: new Blob(['raster']),
    thumbPng: new Blob(['thumb']),
    preview: {} as ImageBitmap,
  };
  const deps = (over: Partial<PrepareDeps> = {}): PrepareDeps => ({
    prepareImage: vi.fn(async () => reply),
    rasterizePdf: vi.fn(async () => ({
      rasterPng: new Blob(['page']),
      thumbPng: new Blob(['t']),
      widthPx: 2480,
      heightPx: 3508,
      pageCount: 2,
    })),
    ...over,
  });

  it('an image: meta from the worker reply, re-encode only when EXIF orientation is not 1', async () => {
    const d = deps();
    const file = fileOf(pngHeader(12_000, 9000), 'big.png');
    const upright = { kind: 'png' as const, sizeBytes: 1, widthPx: 12_000, heightPx: 9000, exifOrientation: 1 };
    const prepared = await preparePlan(file, upright, d);
    expect(d.prepareImage).toHaveBeenCalledWith(file, false);
    expect(prepared.meta).toEqual({
      widthPx: 8000,
      heightPx: 6000,
      originalWidthPx: 12_000,
      originalHeightPx: 9000,
      pdfPageCount: null,
      downscaled: true,
    });
    await preparePlan(file, { ...upright, kind: 'jpeg', exifOrientation: 6 }, d);
    expect(d.prepareImage).toHaveBeenLastCalledWith(file, true);
  });

  it('a PDF: page 1 is the raster, the page count goes in the meta', async () => {
    const d = deps();
    const prepared = await preparePlan(
      pdfFile(),
      { kind: 'pdf', sizeBytes: 5, widthPx: null, heightPx: null, exifOrientation: 1 },
      d,
    );
    expect(d.prepareImage).not.toHaveBeenCalled();
    expect(prepared.meta).toEqual({
      widthPx: 2480,
      heightPx: 3508,
      originalWidthPx: 2480,
      originalHeightPx: 3508,
      pdfPageCount: 2,
      downscaled: false,
    });
    expect(prepared.raster).not.toBeNull();
  });

  it('sends meta first, then original, raster and thumb (the server validates meta before streaming files)', async () => {
    const prepared = await preparePlan(
      fileOf(pngHeader(12_000, 9000), 'big.png'),
      { kind: 'png', sizeBytes: 1, widthPx: 12_000, heightPx: 9000, exifOrientation: 1 },
      deps(),
    );
    const form = buildUploadForm(prepared);
    expect([...form.keys()]).toEqual(['meta', 'original', 'raster', 'thumb']);
    expect(JSON.parse(form.get('meta') as string)).toMatchObject({ widthPx: 8000, downscaled: true });
    expect((form.get('original') as File).name).toBe('big.png');
  });

  it('leaves out the raster when the original is the working raster', async () => {
    const d = deps({ prepareImage: vi.fn(async () => ({ ...reply, rasterPng: null, downscaled: false })) });
    const prepared = await preparePlan(
      fileOf(pngHeader(800, 600), 'a.png'),
      { kind: 'png', sizeBytes: 1, widthPx: 800, heightPx: 600, exifOrientation: 1 },
      d,
    );
    expect([...buildUploadForm(prepared).keys()]).toEqual(['meta', 'original', 'thumb']);
  });

  it('a failing worker leaves nothing prepared (the error reaches the caller)', async () => {
    const d = deps({
      prepareImage: vi.fn(async () => {
        throw new ImportError('unreadable', "This image couldn't be read.");
      }),
    });
    const e = await failure(
      preparePlan(
        fileOf(pngHeader(10, 10, 4), 'truncated.png'),
        { kind: 'png', sizeBytes: 1, widthPx: 10, heightPx: 10, exifOrientation: 1 },
        d,
      ),
    );
    expect(e.message).toBe("This image couldn't be read.");
  });
});

describe('notices after an import', () => {
  const plan = (over: Partial<PlanFileDto>): PlanFileDto => ({
    id: 'p',
    originalName: 'plan.png',
    mime: 'image/png',
    sizeBytes: 1,
    originalUrl: '/o',
    rasterUrl: '/r',
    widthPx: 2000,
    heightPx: 1500,
    originalWidthPx: 2000,
    originalHeightPx: 1500,
    pdfPageCount: null,
    downscaled: false,
    ...over,
  });

  it('nothing to say about an ordinary plan', () => {
    expect(importNotices(plan({}))).toEqual([]);
  });

  it('a multi-page PDF: "Using page 1 of N" (R-08)', () => {
    expect(importNotices(plan({ pdfPageCount: 2 })).map((n) => n.text)).toEqual(['Using page 1 of 2.']);
    expect(importNotices(plan({ pdfPageCount: 1 }))).toEqual([]);
  });

  it('a downscaled image names both sizes and says the original is kept (R-07)', () => {
    const [notice] = importNotices(
      plan({ downscaled: true, originalWidthPx: 12_000, originalHeightPx: 9000, widthPx: 8000, heightPx: 6000 }),
    );
    expect(notice?.text).toContain('12000 × 9000');
    expect(notice?.text).toContain('8000 × 6000');
    expect(notice?.text).toContain('original is kept');
  });

  it('under 800 px warns about low resolution (R-07)', () => {
    expect(importNotices(plan({ widthPx: 799, heightPx: 500 }))).toEqual([
      { text: 'Low resolution: detecting walls may be unreliable.', warning: true },
    ]);
    expect(importNotices(plan({ widthPx: 800, heightPx: 500 }))).toEqual([]);
  });
});

describe('describeImportFailure', () => {
  it('uses the import error text as is', () => {
    expect(describeImportFailure(new ImportError('unsupported', 'No.'))).toBe('No.');
  });

  it('explains server failures', () => {
    expect(describeImportFailure(new ApiError('network', 'x'))).toContain("Can't reach the local server");
    expect(describeImportFailure(new ApiError('http', 'big', 413, 'PAYLOAD_TOO_LARGE'))).toContain('too large');
    expect(
      describeImportFailure(new ApiError('http', 'The working raster is larger than 8000 px.', 422, 'FILE_INVALID')),
    ).toBe('The working raster is larger than 8000 px.');
  });
});

describe('Home hand-over', () => {
  it('names the project after the file and hands the file over once, after the project exists', async () => {
    const file = fileOf(pngHeader(900, 600), 'Flat on Długa.png');
    const navigate = vi.fn();
    await startImportFromHome(file, { createProject: async (name) => ({ id: `id:${name}` }), navigate });
    expect(navigate).toHaveBeenCalledWith('/p/id:Flat on Długa');
    expect(takePendingImport('someone-else')).toBeNull();
    expect(takePendingImport('id:Flat on Długa')).toBe(file);
    expect(takePendingImport('id:Flat on Długa')).toBeNull();
  });

  it('refuses an unsupported file before any project is created', async () => {
    const createProject = vi.fn(async () => ({ id: 'x' }));
    await expect(
      startImportFromHome(fileOf('plain text', 'notes.png'), { createProject, navigate: vi.fn() }),
    ).rejects.toThrow("isn't a supported plan file");
    expect(createProject).not.toHaveBeenCalled();
  });

  it('project names: extension dropped, 80 characters at most, never empty', () => {
    expect(projectNameFor('Mieszkanie.v2.final.pdf')).toBe('Mieszkanie.v2.final');
    expect(projectNameFor(`${'x'.repeat(100)}.png`)).toHaveLength(80);
    expect(projectNameFor('.png')).toBe('Floor plan');
  });
});

describe('the file picker hook', () => {
  it('opens only while an import flow is mounted', () => {
    expect(openPlanPicker()).toBe(false);
    const open = vi.fn();
    const off = registerPlanPicker(open);
    expect(openPlanPicker()).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    off();
    expect(openPlanPicker()).toBe(false);
  });
});

describe('PDF helpers (no pdf.js in Node tests, A§1.1)', () => {
  it('renders at 300 DPI, capped at 6000 px on the longest side (R-08)', () => {
    const a4 = pdfRenderScale(595, 842);
    expect(a4).toBeCloseTo(300 / 72, 9);
    expect(842 * a4).toBeLessThan(6000);
    const poster = pdfRenderScale(2000, 3000); // 3000 pt at 300 DPI would be 12 500 px
    expect(3000 * poster).toBeCloseTo(6000, 6);
  });

  it('maps pdf.js errors by name', () => {
    expect(pdfErrorMessage({ name: 'PasswordException', code: 1 })).toBe(PDF_PASSWORD_MESSAGE);
    expect(PDF_PASSWORD_MESSAGE).toContain("Password-protected PDFs aren't supported");
    expect(pdfErrorMessage({ name: 'InvalidPDFException' })).toBe(PDF_UNREADABLE_MESSAGE);
    expect(pdfErrorMessage(new Error('boom'))).toBe(PDF_UNREADABLE_MESSAGE);
    expect(pdfErrorMessage(null)).toBe(PDF_UNREADABLE_MESSAGE);
  });
});

describe('planPrepare (the worker decides)', () => {
  it('keeps an 8000 px image as is, re-encodes only for EXIF', () => {
    expect(planPrepare(8000, 5000, false)).toEqual({ width: 8000, height: 5000, downscaled: false, encode: false });
    expect(planPrepare(8000, 5000, true)).toMatchObject({ downscaled: false, encode: true });
  });

  it('downscales to 8000 px on the longest side and re-encodes (R-07)', () => {
    expect(planPrepare(12_000, 9000, false)).toEqual({ width: 8000, height: 6000, downscaled: true, encode: true });
    expect(planPrepare(5000, 16_000, false)).toEqual({ width: 2500, height: 8000, downscaled: true, encode: true });
  });
});
