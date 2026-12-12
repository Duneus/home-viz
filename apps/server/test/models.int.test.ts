import fs from 'node:fs';
import path from 'node:path';
import type {
  LibraryItemDto,
  LibraryListResponse,
  LibraryUsageResponse,
  ModelAssetDto,
  ModelImportResponse,
  ModelListResponse,
  ProjectBundle,
} from '@hvm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  concat,
  createProject,
  errorOf,
  filesIn,
  glbBytes,
  gltfJsonBytes,
  modelMeta,
  multipart,
  type PartValue,
  placement,
  pngBytes,
  startServer,
  type TestServer,
  tmpFiles,
  uuid,
  withPlacements,
} from './helpers';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());

async function uploadModel(parts: readonly (readonly [string, PartValue])[]) {
  const { payload, headers } = await multipart(parts);
  return s.app.inject({ method: 'POST', url: '/api/models', payload, headers });
}
const glb = (json?: unknown) => ({ bytes: glbBytes(json), filename: 'chair.glb', type: 'model/gltf-binary' });
const thumb = (side = 512) => ({ bytes: pngBytes(side, side, 80), filename: 't.png', type: 'image/png' });

async function importModel(name = 'Chair'): Promise<ModelImportResponse> {
  const res = await uploadModel([
    ['meta', modelMeta({ name })],
    ['file', glb()],
    ['thumb', thumb()],
  ]);
  expect(res.statusCode).toBe(201);
  return res.json() as ModelImportResponse;
}

describe('POST /api/models', () => {
  it('stores a GLB with its thumbnail and creates the library item in one go', async () => {
    const { asset, libraryItem } = await importModel('Armchair');
    expect(asset).toMatchObject({
      originalName: 'chair.glb',
      format: 'glb',
      triangleCount: 1200,
      orientation: [0, 0, 0, 1],
      orientedBBoxM: { min: [0, 0, 0], max: [0.5, 0.9, 0.5] },
      thumbnailUrl: `/api/files/thumbs/model-${asset.id}.png`,
      fileUrl: `/api/files/models/${asset.id}.glb`,
    });
    expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(libraryItem).toMatchObject({
      name: 'Armchair',
      kind: 'model',
      modelAssetId: asset.id,
      catalogType: null,
      widthCm: 50,
      heightCm: 90,
      collides: true,
      thumbnailUrl: asset.thumbnailUrl,
    });
    const file = await s.app.inject({ method: 'GET', url: asset.fileUrl });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('model/gltf-binary');
    expect((await s.app.inject({ method: 'GET', url: asset.thumbnailUrl as string })).statusCode).toBe(200);
  });

  it('accepts a self-contained .gltf and a model without thumbnail', async () => {
    const json = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: 4, uri: 'data:application/octet-stream;base64,AAAAAA==' }],
      extensionsRequired: ['KHR_mesh_quantization'],
    };
    const res = await uploadModel([
      ['meta', modelMeta()],
      ['file', { bytes: gltfJsonBytes(json), filename: 'a.gltf', type: 'model/gltf+json' }],
    ]);
    expect(res.statusCode).toBe(201);
    const { asset, libraryItem } = res.json() as ModelImportResponse;
    expect(asset.format).toBe('gltf');
    expect(asset.thumbnailUrl).toBeNull();
    expect(libraryItem.thumbnailUrl).toBeNull();
    expect((await s.app.inject({ method: 'GET', url: asset.fileUrl })).headers['content-type']).toBe('model/gltf+json');
  });

  it('rejects a .gltf with an external reference with 422 external-refs', async () => {
    const res = await uploadModel([
      ['meta', modelMeta()],
      [
        'file',
        {
          bytes: gltfJsonBytes({ asset: { version: '2.0' }, buffers: [{ byteLength: 4, uri: 'scene.bin' }] }),
          filename: 'a.gltf',
        },
      ],
    ]);
    expect(res.statusCode).toBe(422);
    expect(errorOf(res)).toMatchObject({ code: 'FILE_INVALID', details: { reason: 'external-refs' } });
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('rejects a GLB that requires KTX2 with 422 and the extension name', async () => {
    const res = await uploadModel([
      ['meta', modelMeta()],
      ['file', glb({ asset: { version: '2.0' }, extensionsRequired: ['KHR_texture_basisu'] })],
    ]);
    expect(res.statusCode).toBe(422);
    expect(errorOf(res).details).toEqual({ reason: 'unsupported-extension', extension: 'KHR_texture_basisu' });
  });

  it('rejects broken or non-glTF-2 files with 422', async () => {
    const truncated = glbBytes().subarray(0, 30);
    const cases: { bytes: Uint8Array; reason: string }[] = [
      { bytes: truncated, reason: 'corrupt' },
      { bytes: gltfJsonBytes({ asset: { version: '1.0' } }), reason: 'not-gltf2' },
      { bytes: new TextEncoder().encode('{ definitely not json'), reason: 'corrupt' },
    ];
    for (const c of cases) {
      const res = await uploadModel([
        ['meta', modelMeta()],
        ['file', { bytes: c.bytes, filename: 'x.glb' }],
      ]);
      expect(res.statusCode, c.reason).toBe(422);
      expect(errorOf(res).details).toMatchObject({ reason: c.reason });
    }
  });

  it('rejects other file types with 415', async () => {
    const res = await uploadModel([
      ['meta', modelMeta()],
      ['file', { bytes: pngBytes(10, 10, 100), filename: 'x.glb' }],
    ]);
    expect(res.statusCode).toBe(415);
  });

  it('rejects files over the limit with 413 and removes tmp files', async () => {
    const res = await uploadModel([
      ['meta', modelMeta()],
      ['file', { bytes: concat(glbBytes(), new Uint8Array(64 * 1024)), filename: 'x.glb' }],
    ]);
    expect(res.statusCode).toBe(413);
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('rejects an oversized or non-PNG thumbnail', async () => {
    const big = await uploadModel([
      ['meta', modelMeta()],
      ['file', glb()],
      ['thumb', thumb(513)],
    ]);
    expect(big.statusCode).toBe(422);
    const wrong = await uploadModel([
      ['meta', modelMeta()],
      ['file', glb()],
      ['thumb', { bytes: glbBytes(), filename: 't.png' }],
    ]);
    expect(wrong.statusCode).toBe(415);
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('answers 400 for meta after the file, missing meta, invalid meta and a missing file', async () => {
    const cases: (readonly (readonly [string, PartValue])[])[] = [
      [
        ['file', glb()],
        ['meta', modelMeta()],
      ],
      [['file', glb()]],
      [
        ['meta', modelMeta({ widthCm: -3 })],
        ['file', glb()],
      ],
      [
        ['meta', modelMeta({ orientation: [0, 0, 1] })],
        ['file', glb()],
      ],
      [
        ['meta', modelMeta({ color: 'red' })],
        ['file', glb()],
      ],
      [['meta', modelMeta()]],
    ];
    for (const [i, parts] of cases.entries()) {
      const res = await uploadModel(parts);
      expect(res.statusCode, `case ${i}`).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    }
    expect(tmpFiles(s.dataDir)).toEqual([]);
  });

  it('leaves no files behind after any rejection', async () => {
    const before = filesIn(s.dataDir, 'models').length;
    await uploadModel([
      ['meta', modelMeta()],
      ['file', glb({ asset: { version: '2.0' }, extensionsRequired: ['X_unknown'] })],
      ['thumb', thumb()],
    ]);
    expect(filesIn(s.dataDir, 'models').length).toBe(before);
  });
});

describe('model lookups', () => {
  it('GET /api/models/:id returns the asset, 404 otherwise', async () => {
    const { asset } = await importModel();
    const res = await s.app.inject({ method: 'GET', url: `/api/models/${asset.id}` });
    expect(res.json()).toEqual(asset);
    expect((await s.app.inject({ method: 'GET', url: `/api/models/${uuid()}` })).statusCode).toBe(404);
    expect((await s.app.inject({ method: 'GET', url: '/api/models/zzz' })).statusCode).toBe(400);
  });

  it('GET /api/models?ids= returns known assets and omits unknown ones', async () => {
    const a = await importModel('A');
    const b = await importModel('B');
    const res = await s.app.inject({
      method: 'GET',
      url: `/api/models?ids=${a.asset.id},${uuid()},${b.asset.id},${a.asset.id}`,
    });
    const ids = (res.json() as ModelListResponse).assets.map((x: ModelAssetDto) => x.id).sort();
    expect(ids).toEqual([a.asset.id, b.asset.id].sort());
    expect(
      ((await s.app.inject({ method: 'GET', url: '/api/models?ids=' })).json() as ModelListResponse).assets,
    ).toEqual([]);
  });

  it('rejects more than 200 ids', async () => {
    const ids = Array.from({ length: 201 }, uuid).join(',');
    expect((await s.app.inject({ method: 'GET', url: `/api/models?ids=${ids}` })).statusCode).toBe(400);
  });

  it('the project bundle lists exactly the assets its placements reference', async () => {
    const used = await importModel('Used');
    await importModel('Unused');
    const p = await createProject(s.app);
    const layoutId = Object.keys(p.doc.layouts)[0] as string;
    const doc = withPlacements(
      p.doc,
      placement(layoutId, { kind: 'model', catalogType: null, modelAssetId: used.asset.id, name: 'Chair' }),
      placement(layoutId, { kind: 'model', catalogType: null, modelAssetId: used.asset.id, name: 'Chair 2' }),
      placement(layoutId, { kind: 'model', catalogType: null, modelAssetId: uuid(), name: 'Deleted model' }),
      placement(layoutId),
    );
    await s.app.inject({ method: 'PUT', url: `/api/projects/${p.project.id}/doc`, payload: { baseRev: 1, doc } });
    const bundle = (
      await s.app.inject({ method: 'GET', url: `/api/projects/${p.project.id}` })
    ).json() as ProjectBundle;
    expect(bundle.modelAssets.map((a) => a.id)).toEqual([used.asset.id]);
  });
});

describe('library', () => {
  const box = (over: Record<string, unknown> = {}) => ({
    name: 'Crate',
    kind: 'box',
    catalogType: null,
    modelAssetId: null,
    widthCm: 60,
    depthCm: 40,
    heightCm: 50,
    elevationCm: 0,
    color: '#112233',
    collides: true,
    notes: '',
    ...over,
  });
  const post = (payload: unknown) => s.app.inject({ method: 'POST', url: '/api/library', payload: payload as object });

  it('creates catalog and box items; thumbnailUrl is null for both', async () => {
    const b = await post(box());
    expect(b.statusCode).toBe(201);
    expect(b.json()).toMatchObject({ name: 'Crate', kind: 'box', thumbnailUrl: null, collides: true });
    const c = await post(box({ name: 'My sofa', kind: 'catalog', catalogType: 'sofa' }));
    expect(c.statusCode).toBe(201);
    expect((c.json() as LibraryItemDto).catalogType).toBe('sofa');
  });

  it('creates a model item for an existing asset (with the asset thumbnail) and 404s for an unknown asset', async () => {
    const { asset } = await importModel();
    const ok = await post(box({ name: 'Chair copy', kind: 'model', modelAssetId: asset.id }));
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ modelAssetId: asset.id, thumbnailUrl: asset.thumbnailUrl });
    const missing = await post(box({ kind: 'model', modelAssetId: uuid() }));
    expect(missing.statusCode).toBe(404);
    expect(errorOf(missing).code).toBe('NOT_FOUND');
  });

  it('rejects inconsistent or out-of-range items with 400', async () => {
    for (const body of [
      box({ kind: 'catalog', catalogType: null }),
      box({ kind: 'box', catalogType: 'sofa' }),
      box({ kind: 'model', modelAssetId: null }),
      box({ widthCm: 5 }),
      box({ heightCm: 501 }),
      box({ name: '' }),
      box({ color: 'blue' }),
      box({ widthCm: Number.NaN }),
      {},
    ]) {
      const res = await post(body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  it('lists, searches case-insensitively and filters by kind', async () => {
    await post(box({ name: 'Lib Zebra Crate' }));
    await post(box({ name: 'lib zebra sofa', kind: 'catalog', catalogType: 'sofa' }));
    await post(box({ name: 'Lib 100% wool' }));
    const names = async (q: string) =>
      ((await s.app.inject({ method: 'GET', url: `/api/library${q}` })).json() as LibraryListResponse).items.map(
        (i) => i.name,
      );
    expect(await names('?q=ZEBRA')).toEqual(['Lib Zebra Crate', 'lib zebra sofa']);
    expect(await names('?q=zebra&kind=box')).toEqual(['Lib Zebra Crate']);
    expect(await names('?q=100%25')).toEqual(['Lib 100% wool']);
    expect(await names('?q=%25')).toEqual(['Lib 100% wool']);
    expect((await names('?kind=catalog')).includes('lib zebra sofa')).toBe(true);
    expect(await names('?q=nothing-like-this')).toEqual([]);
    const bad = await s.app.inject({ method: 'GET', url: '/api/library?kind=chair' });
    expect(bad.statusCode).toBe(400);
  });

  it('patches name, dimensions, colour, collision flag and notes', async () => {
    const item = (await post(box({ name: 'Patch me' }))).json() as LibraryItemDto;
    const res = await s.app.inject({
      method: 'PATCH',
      url: `/api/library/${item.id}`,
      payload: { name: 'Patched', widthCm: 70, collides: false, notes: 'n', color: '#ffffff' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Patched',
      widthCm: 70,
      depthCm: 40,
      collides: false,
      notes: 'n',
      color: '#ffffff',
    });
    expect((res.json() as LibraryItemDto).updatedAt >= item.updatedAt).toBe(true);
  });

  it('refuses to patch the kind or the model link, and invalid values', async () => {
    const item = (await post(box({ name: 'Fixed kind' }))).json() as LibraryItemDto;
    const patch = (payload: unknown) =>
      s.app.inject({ method: 'PATCH', url: `/api/library/${item.id}`, payload: payload as object });
    expect((await patch({ kind: 'catalog' })).statusCode).toBe(400);
    expect((await patch({ modelAssetId: uuid() })).statusCode).toBe(400);
    expect((await patch({ widthCm: 1 })).statusCode).toBe(400);
    expect((await patch({ name: '' })).statusCode).toBe(400);
    expect(
      (await s.app.inject({ method: 'PATCH', url: `/api/library/${uuid()}`, payload: { name: 'x' } })).statusCode,
    ).toBe(404);
  });

  it('deletes items but keeps the model asset until startup GC', async () => {
    const { asset, libraryItem } = await importModel();
    expect((await s.app.inject({ method: 'DELETE', url: `/api/library/${libraryItem.id}` })).statusCode).toBe(204);
    expect((await s.app.inject({ method: 'DELETE', url: `/api/library/${libraryItem.id}` })).statusCode).toBe(404);
    expect((await s.app.inject({ method: 'GET', url: `/api/models/${asset.id}` })).statusCode).toBe(200);
    expect(fs.existsSync(path.join(s.dataDir, 'models', `${asset.id}.glb`))).toBe(true);
  });

  it('counts usage from the placements of all projects', async () => {
    const item = (await post(box({ name: 'Used item' }))).json() as LibraryItemDto;
    expect(
      (await s.app.inject({ method: 'GET', url: `/api/library/${item.id}/usage` })).json() as LibraryUsageResponse,
    ).toEqual({
      placements: 0,
      projects: 0,
    });
    const save = async (placementsCount: number) => {
      const p = await createProject(s.app);
      const layoutId = Object.keys(p.doc.layouts)[0] as string;
      const doc = withPlacements(
        p.doc,
        ...Array.from({ length: placementsCount }, () => placement(layoutId, { libraryItemId: item.id })),
        placement(layoutId, { libraryItemId: uuid() }),
      );
      await s.app.inject({ method: 'PUT', url: `/api/projects/${p.project.id}/doc`, payload: { baseRev: 1, doc } });
    };
    await save(2);
    await save(1);
    await save(0);
    const usage = (await s.app.inject({ method: 'GET', url: `/api/library/${item.id}/usage` })).json();
    expect(usage).toEqual({ placements: 3, projects: 2 });
    expect((await s.app.inject({ method: 'GET', url: `/api/library/${uuid()}/usage` })).statusCode).toBe(404);
  });
});
