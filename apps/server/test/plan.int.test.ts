import fs from 'node:fs';
import path from 'node:path';
import type { PlanFileDto, ProjectBundle, ProjectListResponse } from '@hvm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProject,
  errorOf,
  filesIn,
  jpegBytes,
  multipart,
  type PartValue,
  pdfBytes,
  planMeta,
  pngBytes,
  startServer,
  type TestServer,
  tmpFiles,
  uuid,
  webpBytes,
} from './helpers';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());

async function upload(projectId: string, parts: readonly (readonly [string, PartValue])[]) {
  const { payload, headers } = await multipart(parts);
  return s.app.inject({ method: 'POST', url: `/api/projects/${projectId}/plan`, payload, headers });
}
const png = (w = 800, h = 600, name = 'plan.png') => ({
  bytes: pngBytes(w, h, 200),
  filename: name,
  type: 'image/png',
});
const thumb = (w = 400, h = 300) => ({ bytes: pngBytes(w, h, 100), filename: 'thumb.png', type: 'image/png' });

describe('POST /plan: accepted uploads', () => {
  it('stores a PNG as its own raster, with a thumbnail, and exposes it in the bundle and list', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['thumb', thumb()],
    ]);
    expect(res.statusCode).toBe(201);
    const dto = res.json() as PlanFileDto;
    expect(dto).toMatchObject({
      originalName: 'plan.png',
      mime: 'image/png',
      sizeBytes: 200,
      widthPx: 800,
      heightPx: 600,
      downscaled: false,
      pdfPageCount: null,
    });
    expect(dto.rasterUrl).toBe(dto.originalUrl);

    const file = await s.app.inject({ method: 'GET', url: dto.originalUrl });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(file.rawPayload.length).toBe(200);

    const bundle = (
      await s.app.inject({ method: 'GET', url: `/api/projects/${p.project.id}` })
    ).json() as ProjectBundle;
    expect(bundle.plan).toEqual(dto);
    expect(bundle.project.hasPlan).toBe(true);
    expect(bundle.project.thumbnailUrl).toBe(`/api/files/thumbs/project-${p.project.id}.png`);
    expect(bundle.project.updatedAt > p.project.updatedAt).toBe(true);
    const thumbRes = await s.app.inject({ method: 'GET', url: bundle.project.thumbnailUrl as string });
    expect(thumbRes.statusCode).toBe(200);

    const list = (await s.app.inject({ method: 'GET', url: '/api/projects' })).json() as ProjectListResponse;
    expect(list.projects.find((x) => x.id === p.project.id)?.hasPlan).toBe(true);
  });

  it('accepts JPEG and WebP originals without a raster', async () => {
    const jpg = await createProject(s.app);
    const r1 = await upload(jpg.project.id, [
      ['meta', planMeta({ widthPx: 640, heightPx: 480, originalWidthPx: 640, originalHeightPx: 480 })],
      ['original', { bytes: jpegBytes(640, 480), filename: 'Plan.JPEG', type: 'image/jpeg' }],
    ]);
    expect(r1.statusCode).toBe(201);
    expect((r1.json() as PlanFileDto).mime).toBe('image/jpeg');
    expect((r1.json() as PlanFileDto).originalUrl).toMatch(/\.jpg$/);

    const webp = await createProject(s.app);
    const r2 = await upload(webp.project.id, [
      ['meta', planMeta({ widthPx: 300, heightPx: 200, originalWidthPx: 300, originalHeightPx: 200 })],
      ['original', { bytes: webpBytes(300, 200), filename: 'plan.webp' }],
    ]);
    expect(r2.statusCode).toBe(201);
    expect((r2.json() as PlanFileDto).mime).toBe('image/webp');
  });

  it('stores a PDF with its required raster', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      [
        'meta',
        planMeta({ widthPx: 1200, heightPx: 900, originalWidthPx: 595, originalHeightPx: 842, pdfPageCount: 3 }),
      ],
      ['original', { bytes: pdfBytes(), filename: 'flat.pdf', type: 'application/pdf' }],
      ['raster', png(1200, 900, 'r.png')],
      ['thumb', thumb()],
    ]);
    expect(res.statusCode).toBe(201);
    const dto = res.json() as PlanFileDto;
    expect(dto).toMatchObject({ mime: 'application/pdf', pdfPageCount: 3, widthPx: 1200, originalWidthPx: 595 });
    expect(dto.rasterUrl).toMatch(/\.raster\.png$/);
    expect(dto.rasterUrl).not.toBe(dto.originalUrl);
    const pdf = await s.app.inject({ method: 'GET', url: dto.originalUrl });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((await s.app.inject({ method: 'GET', url: dto.rasterUrl })).statusCode).toBe(200);
  });

  it('stores a downscaled raster next to the original', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      [
        'meta',
        planMeta({ widthPx: 8000, heightPx: 4000, originalWidthPx: 12000, originalHeightPx: 6000, downscaled: true }),
      ],
      ['original', png(12000, 6000, 'big.png')],
      ['raster', png(8000, 4000, 'r.png')],
    ]);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ downscaled: true, widthPx: 8000, originalWidthPx: 12000 });
  });
});

describe('POST /plan: rejected uploads', () => {
  it('replaces the plan while the stored document has no calibration, and removes the old files', async () => {
    const p = await createProject(s.app);
    const first = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png(800, 600, 'wrong.png')],
      ['thumb', thumb()],
    ]);
    expect(first.statusCode).toBe(201);
    const firstDto = first.json() as PlanFileDto;
    const plansBefore = filesIn(s.dataDir, 'plans').length;

    const second = await upload(p.project.id, [
      ['meta', planMeta({ widthPx: 1000, heightPx: 700 })],
      ['original', png(1000, 700, 'right.png')],
    ]);
    expect(second.statusCode).toBe(201);
    const dto = second.json() as PlanFileDto;
    expect(dto).toMatchObject({ originalName: 'right.png', widthPx: 1000, heightPx: 700 });
    expect(dto.id).not.toBe(firstDto.id);

    expect(filesIn(s.dataDir, 'plans').length).toBe(plansBefore);
    expect((await s.app.inject({ method: 'GET', url: firstDto.originalUrl })).statusCode).toBe(404);
    const bundle = (
      await s.app.inject({ method: 'GET', url: `/api/projects/${p.project.id}` })
    ).json() as ProjectBundle;
    expect(bundle.plan).toEqual(dto);
    expect(bundle.project.thumbnailUrl).toBeNull();
  });

  it('rejects a second plan with 409 once the document is calibrated, and leaves the first intact', async () => {
    const p = await createProject(s.app);
    const parts = [
      ['meta', planMeta()],
      ['original', png()],
    ] as const;
    expect((await upload(p.project.id, parts)).statusCode).toBe(201);
    const doc = { ...p.doc, calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 80 } };
    const saved = await s.app.inject({
      method: 'PUT',
      url: `/api/projects/${p.project.id}/doc`,
      payload: { baseRev: 1, doc },
    });
    expect(saved.statusCode).toBe(200);

    const before = filesIn(s.dataDir, 'plans').length;
    const second = await upload(p.project.id, parts);
    expect(second.statusCode).toBe(409);
    expect(errorOf(second).code).toBe('CONFLICT');
    expect(filesIn(s.dataDir, 'plans').length).toBe(before);
  });

  it('rejects wrong magic bytes with 415', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', { bytes: new TextEncoder().encode('GIF89a not a plan'), filename: 'plan.png' }],
    ]);
    expect(res.statusCode).toBe(415);
    expect(errorOf(res).code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('rejects an extension that contradicts the content with 415', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', { bytes: pngBytes(800, 600, 100), filename: 'plan.jpg' }],
    ]);
    expect(res.statusCode).toBe(415);
  });

  it('rejects an original over the limit with 413 and leaves no tmp files', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', { bytes: pngBytes(800, 600, 64 * 1024 + 1), filename: 'plan.png' }],
    ]);
    expect(res.statusCode).toBe(413);
    expect(errorOf(res).code).toBe('PAYLOAD_TOO_LARGE');
    expect(tmpFiles(s.dataDir)).toEqual([]);
    expect(
      ((await s.app.inject({ method: 'GET', url: `/api/projects/${p.project.id}` })).json() as ProjectBundle).plan,
    ).toBeNull();
  });

  it('rejects a thumbnail over the limit with 413', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['thumb', { bytes: pngBytes(400, 300, 8 * 1024 + 1), filename: 't.png' }],
    ]);
    expect(res.statusCode).toBe(413);
    expect(tmpFiles(s.dataDir)).toEqual([]);
    expect(filesIn(s.dataDir, 'plans').some((f) => f.includes(p.project.id))).toBe(false);
  });

  it('rejects a 20000 x 20000 PNG header (400 MP) with 422', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta({ originalWidthPx: 20000, originalHeightPx: 20000 })],
      ['original', { bytes: pngBytes(20000, 20000, 100), filename: 'huge.png' }],
    ]);
    expect(res.statusCode).toBe(422);
    expect(errorOf(res)).toMatchObject({ code: 'FILE_INVALID', details: { reason: 'too-many-pixels' } });
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('rejects a corrupt image header with 422', async () => {
    const p = await createProject(s.app);
    const bytes = pngBytes(800, 600, 100);
    bytes.set([0x49, 0x44, 0x41, 0x54], 12); // IDAT where IHDR must be
    const res = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', { bytes, filename: 'plan.png' }],
    ]);
    expect(res.statusCode).toBe(422);
    expect(errorOf(res).details).toMatchObject({ reason: 'corrupt-header' });
  });

  it('requires a raster for PDFs and for downscaled images (400)', async () => {
    const p = await createProject(s.app);
    const pdf = await upload(p.project.id, [
      ['meta', planMeta({ pdfPageCount: 1 })],
      ['original', { bytes: pdfBytes(), filename: 'a.pdf' }],
    ]);
    expect(pdf.statusCode).toBe(400);
    const down = await upload(p.project.id, [
      ['meta', planMeta({ downscaled: true })],
      ['original', png()],
    ]);
    expect(down.statusCode).toBe(400);
  });

  it('checks the raster: PNG magic, dimensions equal to meta, longest side <= 8000', async () => {
    const p = await createProject(s.app);
    const notPng = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['raster', { bytes: jpegBytes(800, 600), filename: 'r.png' }],
    ]);
    expect(notPng.statusCode).toBe(415);

    const mismatch = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['raster', png(700, 600, 'r.png')],
    ]);
    expect(mismatch.statusCode).toBe(422);
    expect(errorOf(mismatch).details).toMatchObject({ reason: 'dimension-mismatch' });

    const tooBig = await upload(p.project.id, [
      ['meta', planMeta({ widthPx: 9000, heightPx: 100 })],
      ['original', png()],
      ['raster', png(9000, 100, 'r.png')],
    ]);
    expect(tooBig.statusCode).toBe(422);
    expect(errorOf(tooBig).details).toMatchObject({ reason: 'too-large' });

    const originalDimsWrong = await upload(p.project.id, [
      ['meta', planMeta({ widthPx: 123 })],
      ['original', png()],
    ]);
    expect(originalDimsWrong.statusCode).toBe(422);
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('checks the thumbnail: PNG, longest side <= 400', async () => {
    const p = await createProject(s.app);
    const big = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['thumb', thumb(401, 100)],
    ]);
    expect(big.statusCode).toBe(422);
    const wrong = await upload(p.project.id, [
      ['meta', planMeta()],
      ['original', png()],
      ['thumb', { bytes: jpegBytes(10, 10), filename: 't.png' }],
    ]);
    expect(wrong.statusCode).toBe(415);
  });

  it('answers 400 when meta is missing, after a file, invalid, duplicated or the original is missing', async () => {
    const p = await createProject(s.app);
    const cases: (readonly (readonly [string, PartValue])[])[] = [
      [['original', png()]],
      [
        ['original', png()],
        ['meta', planMeta()],
      ],
      [
        ['meta', '{not json'],
        ['original', png()],
      ],
      [
        ['meta', JSON.stringify({ widthPx: 0 })],
        ['original', png()],
      ],
      [
        ['meta', planMeta()],
        ['meta', planMeta()],
        ['original', png()],
      ],
      [['meta', planMeta()]],
      [
        ['meta', planMeta()],
        ['original', png()],
        ['extra', png()],
      ],
      [
        ['meta', planMeta()],
        ['original', png()],
        ['original', png()],
      ],
    ];
    for (const [i, parts] of cases.entries()) {
      const res = await upload(p.project.id, parts);
      expect(res.statusCode, `case ${i}: ${res.body}`).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    }
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('rejects non-multipart requests with 415', async () => {
    const p = await createProject(s.app);
    const res = await s.app.inject({ method: 'POST', url: `/api/projects/${p.project.id}/plan`, payload: { a: 1 } });
    expect(res.statusCode).toBe(415);
  });

  it('answers 404 for an unknown project and 400 for a bad id', async () => {
    const parts = [
      ['meta', planMeta()],
      ['original', png()],
    ] as const;
    expect((await upload(uuid(), parts)).statusCode).toBe(404);
    expect((await upload('nope', parts)).statusCode).toBe(400);
  });
});

describe('body limit', () => {
  it('applies the JSON body limit to JSON only, not to multipart uploads', async () => {
    const small = await startServer({ limits: { jsonBodyBytes: 1024, planOriginalBytes: 64 * 1024 } });
    try {
      const p = await createProject(small.app);
      const { payload, headers } = await multipart([
        ['meta', planMeta()],
        ['original', { bytes: pngBytes(800, 600, 20 * 1024), filename: 'plan.png' }],
      ]);
      const res = await small.app.inject({
        method: 'POST',
        url: `/api/projects/${p.project.id}/plan`,
        payload,
        headers,
      });
      expect(res.statusCode).toBe(201);
    } finally {
      await small.close();
    }
  });
});

describe('project deletion', () => {
  it('removes the plan files and the thumbnail from disk', async () => {
    const p = await createProject(s.app);
    const res = await upload(p.project.id, [
      ['meta', planMeta({ widthPx: 1200, heightPx: 900, pdfPageCount: 1 })],
      ['original', { bytes: pdfBytes(), filename: 'a.pdf' }],
      ['raster', png(1200, 900, 'r.png')],
      ['thumb', thumb()],
    ]);
    const dto = res.json() as PlanFileDto;
    const names = [dto.originalUrl, dto.rasterUrl].map((u) => path.basename(u));
    const thumbPath = path.join(s.dataDir, 'thumbs', `project-${p.project.id}.png`);
    for (const n of names) expect(fs.existsSync(path.join(s.dataDir, 'plans', n))).toBe(true);
    expect(fs.existsSync(thumbPath)).toBe(true);

    expect((await s.app.inject({ method: 'DELETE', url: `/api/projects/${p.project.id}` })).statusCode).toBe(204);
    for (const n of names) expect(fs.existsSync(path.join(s.dataDir, 'plans', n))).toBe(false);
    expect(fs.existsSync(thumbPath)).toBe(false);
    expect((await s.app.inject({ method: 'GET', url: dto.originalUrl })).statusCode).toBe(404);
  });
});
