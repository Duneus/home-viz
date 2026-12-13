import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { placementsOf, seedFurnishProject } from '../support/furnish';
import { expect, test } from '../support/test';
import { appReady, settled, stat, view3d } from '../support/view3d';

// WP-41 (M7): import 3D models (R-35 to R-38), orient them, give them a real size and place them; every unhappy file.
// The project is seeded through the REST API (calibrated, apartment walls, Furnish step).
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

const GLB = path.resolve(import.meta.dirname, '../fixtures/files/glb');
const file = (name: string) => path.join(GLB, name);

async function openFurnish(page: Page, request: APIRequestContext) {
  const id = await seedFurnishProject(request, `GLB ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await appReady(page);
  await page.getByTestId('items-tab-library').click();
  return id;
}

async function openImport(page: Page) {
  await page.getByTestId('upload-glb').click();
  await expect(page.getByTestId('glb-import-dialog')).toBeVisible();
}

const dims = async (page: Page) =>
  [
    await page.getByTestId('glb-width').inputValue(),
    await page.getByTestId('glb-depth').inputValue(),
    await page.getByTestId('glb-height').inputValue(),
  ].map(Number);

async function pickFile(page: Page, name: string) {
  await page.getByTestId('glb-file-input').setInputFiles(file(name));
}

async function modelAssetCount(request: APIRequestContext): Promise<number> {
  const res = await request.get('/api/library');
  return ((await res.json()) as { items: { kind: string }[] }).items.filter((i) => i.kind === 'model').length;
}

const bounds = async (page: Page) => ((await stat(page, 'model-bounds')) ?? '').split(',').filter(Boolean).map(Number);

test('import a Z-up model, fix its orientation, set its size, place it and see it in 3D', async ({
  page,
  request,
  consoleErrors,
}) => {
  test.setTimeout(90_000);
  // The library is global and outlives retries and reruns: a unique name keeps them apart.
  const chairName = `Test chair ${Date.now().toString(36)}`;
  await openFurnish(page, request);
  const before = await modelAssetCount(request);
  await settled(page);
  expect(await stat(page, 'model-instances')).toBeNull();

  await openImport(page);

  await test.step('a corrupt file is refused with a reason and nothing is stored', async () => {
    await pickFile(page, 'corrupt.glb');
    await expect(page.getByTestId('glb-error')).toContainText("Couldn't read this 3D file");
    await expect(page.getByTestId('glb-error')).toContainText('Nothing was saved');
    expect(await modelAssetCount(request)).toBe(before);
  });

  await test.step('external references and KTX2 textures are named', async () => {
    await pickFile(page, 'external-refs.gltf');
    await expect(page.getByTestId('glb-error')).toContainText('references external files. Export as .glb instead');
    await pickFile(page, 'ktx2.glb');
    await expect(page.getByTestId('glb-error')).toContainText('KTX2');
    expect(await modelAssetCount(request)).toBe(before);
  });

  await test.step('a Z-up model lies on its side until it is rotated', async () => {
    await pickFile(page, 'z-up.glb');
    await expect(page.getByTestId('glb-preview')).toBeVisible();
    await expect(page.getByTestId('glb-facts')).toContainText('0.4 × 1 × 0.6 m'); // W x D x H of the file as is
    expect(await dims(page)).toEqual([40, 100, 60]);
    await page.getByTestId('glb-rot-x-').click(); // Z becomes Y
    await expect(page.getByTestId('glb-facts')).toContainText('0.4 × 0.6 × 1 m');
    expect(await dims(page)).toEqual([40, 60, 100]); // re-prefilled
  });

  await test.step('lock proportions scales the other sizes; unlocked fields are independent', async () => {
    const width = page.getByTestId('glb-width');
    await width.fill('80');
    await width.press('Enter');
    expect(await dims(page)).toEqual([80, 120, 200]);
    await page.getByTestId('glb-lock').uncheck();
    for (const [id, value] of [
      ['glb-width', '50'],
      ['glb-depth', '50'],
      ['glb-height', '100'],
    ] as const) {
      const field = page.getByTestId(id);
      await field.fill(value);
      await field.press('Enter');
    }
    expect(await dims(page)).toEqual([50, 50, 100]);
    await page.getByTestId('glb-name').fill(chairName);
  });

  await test.step('import places it', async () => {
    await expect(page.getByTestId('glb-place')).toBeChecked();
    await page.getByTestId('glb-import').click();
    await expect(page.getByTestId('glb-import-dialog')).toHaveCount(0);
    await expect(page.getByTestId('items-panel').getByText(chairName).first()).toBeVisible();
    expect(await modelAssetCount(request)).toBe(before + 1);
  });

  const chair = (await placementsOf(page)).filter((p) => p.name === chairName);
  expect(chair).toHaveLength(1);
  const placed = chair[0] as Awaited<ReturnType<typeof placementsOf>>[number];
  expect([placed.kind, placed.widthCm, placed.depthCm, placed.heightCm]).toEqual(['model', 50, 50, 100]);

  await test.step('3D shows the model at 50 x 100 x 50 cm, standing on the floor, in 2 draw calls', async () => {
    await expect.poll(() => stat(page, 'model-instances')).toBe('1');
    await settled(page);
    expect(await stat(page, 'model-draw-calls')).toBe('2'); // two materials, merged per material
    const [minX = 0, minY = 0, minZ = 0, maxX = 0, maxY = 0, maxZ = 0] = await bounds(page);
    expect(maxX - minX).toBeCloseTo(0.5, 2);
    expect(maxY - minY).toBeCloseTo(1, 2);
    expect(maxZ - minZ).toBeCloseTo(0.5, 2);
    expect(minY).toBeCloseTo(0, 3);
    expect((minX + maxX) / 2).toBeCloseTo(placed.xCm / 100, 2);
    expect((minZ + maxZ) / 2).toBeCloseTo(placed.yCm / 100, 2);
  });

  await test.step('rotating the placement rotates the model, resizing stretches it', async () => {
    await page.keyboard.press('r');
    await expect.poll(async () => (await placementsOf(page)).find((p) => p.id === placed.id)?.rotationDeg).toBe(90);
    const height = page.getByTestId('placement-height');
    await height.fill('150');
    await height.press('Enter');
    await expect.poll(async () => (await placementsOf(page)).find((p) => p.id === placed.id)?.heightCm).toBe(150);
    await expect.poll(async () => ((await bounds(page))[4] ?? 0) - ((await bounds(page))[1] ?? 0)).toBeCloseTo(1.5, 2);
  });

  await test.step('save the resized model to the library and place it again', async () => {
    await page.getByTestId('placement-save-library').click();
    await page.getByTestId('items-tab-library').click();
    const tiles = page.getByTestId('items-panel').locator('[data-testid^="library-item-"]', { hasText: chairName });
    await expect(tiles).toHaveCount(2);
    await tiles.first().click();
    await expect.poll(async () => (await placementsOf(page)).filter((p) => p.name === chairName).length).toBe(2);
    await expect.poll(() => stat(page, 'model-instances')).toBe('2');
    expect(await stat(page, 'model-draw-calls')).toBe('2'); // the same asset: still two draw calls
  });

  await page.screenshot({ path: test.info().outputPath('placed-model-3d.png') });
  expect(consoleErrors.filter((e) => !e.includes('GPU stall'))).toEqual([]);
});

test('every kind of model imports: Y-up, mm-scaled, Draco, meshopt, multi-mesh, skinned, flat', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000); // seven imports, each with a 3D preview that compiles shaders in software GL
  await openFurnish(page, request);

  // Compressed models are quantised: their sizes agree to within half a centimetre, not exactly.
  const importWithoutPlacing = async (name: string, expectDims: number[], exact = true) => {
    await openImport(page);
    await pickFile(page, name);
    await expect(page.getByTestId('glb-preview')).toBeVisible();
    const got = await dims(page);
    if (exact) expect(got).toEqual(expectDims);
    else for (const [i, v] of expectDims.entries()) expect(got[i]).toBeCloseTo(v, 0);
    await page.getByTestId('glb-name').fill(`${name} ${Date.now().toString(36)}`);
    await page.getByTestId('glb-place').uncheck();
    await page.getByTestId('glb-import').click();
    await expect(page.getByTestId('glb-import-dialog')).toHaveCount(0);
  };

  await test.step('Y-up needs no fixing', async () => {
    await importWithoutPlacing('y-up.glb', [80, 54, 180]);
  });
  await test.step('Draco decodes with the vendored decoder', async () => {
    await importWithoutPlacing('draco.glb', [80, 54, 180], false);
  });
  await test.step('meshopt decodes', async () => {
    await importWithoutPlacing('meshopt.glb', [80, 54, 180], false);
  });
  await test.step('skinned models are measured in the bind pose', async () => {
    await importWithoutPlacing('skinned.glb', [20, 20, 100]);
  });
  await test.step('a flat model gets a 1 cm height', async () => {
    await importWithoutPlacing('flat-rug.glb', [200, 140, 1]);
  });
  await test.step('mm-scaled models warn and keep their ratios with the longest side at 100 cm', async () => {
    await openImport(page);
    await pickFile(page, 'mm-scaled.glb');
    await expect(page.getByTestId('glb-warning')).toContainText('mm or cm');
    expect(await dims(page)).toEqual([44.4, 30, 100]);
    await page.getByTestId('glb-name').fill('mm sideboard');
    await page.getByTestId('glb-place').uncheck();
    await page.getByTestId('glb-import').click();
    await expect(page.getByTestId('glb-import-dialog')).toHaveCount(0);
  });

  await test.step('a multi-mesh model placed three times costs three draw calls, not thirty-six', async () => {
    const name = `Desk ${Date.now().toString(36)}`;
    await openImport(page);
    await pickFile(page, 'multi-mesh.glb');
    await expect(page.getByTestId('glb-facts')).toContainText('1.4 × 0.7 × 0.76 m');
    await page.getByTestId('glb-name').fill(name);
    await page.getByTestId('glb-import').click();
    await expect(page.getByTestId('glb-import-dialog')).toHaveCount(0);
    await expect.poll(() => stat(page, 'model-instances')).toBe('1');
    await page.getByTestId('items-tab-library').click();
    const tile = page.locator('[data-testid^="library-item-"]', { hasText: name });
    await tile.click();
    await tile.click();
    await expect.poll(() => stat(page, 'model-instances')).toBe('3');
    await settled(page);
    expect(await stat(page, 'model-draw-calls')).toBe('3');
    await expect(view3d(page)).toBeVisible();
  });
});

test('a missing model file keeps its placement as a hatched box with a badge', async ({ page, request }) => {
  const projectId = await openFurnish(page, request);
  await openImport(page);
  await pickFile(page, 'y-up.glb');
  await page.getByTestId('glb-name').fill('Vanishing wardrobe');
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/models') && r.request().method() === 'POST'),
    page.getByTestId('glb-import').click(),
  ]);
  const { asset } = (await response.json()) as { asset: { id: string } };
  await expect.poll(() => stat(page, 'model-instances')).toBe('1');
  // Wait for autosave: the reload below must find the placement in the saved document.
  await expect
    .poll(async () => {
      const bundle = (await (await request.get(`/api/projects/${projectId}`)).json()) as {
        doc: { placements: Record<string, { name: string }> };
      };
      return Object.values(bundle.doc.placements).some((p) => p.name === 'Vanishing wardrobe');
    })
    .toBe(true);

  // The server keeps the file under <data dir>/models/<asset id>.glb; remove it behind the app's back.
  const dataDir = process.env.HVM_E2E_DATA_DIR;
  expect(dataDir).toBeTruthy();
  fs.rmSync(path.join(dataDir ?? '', 'models', `${asset.id}.glb`));

  await page.reload();
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await expect(page.getByTestId('model-missing-badge')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('model-missing-badge')).toHaveText('Model file missing');
  expect(await stat(page, 'model-instances')).toBeNull();
  const wardrobe = (await placementsOf(page)).filter((p) => p.name === 'Vanishing wardrobe');
  expect(wardrobe).toHaveLength(1);
  expect([wardrobe[0]?.widthCm, wardrobe[0]?.depthCm, wardrobe[0]?.heightCm]).toEqual([80, 54, 180]);
  await page.screenshot({ path: test.info().outputPath('missing-model-3d.png') });

  // 2D: the glyph is the hatched placeholder too (red stripes), not a plain model rectangle
  const plan = await page.getByTestId('plan-canvas').screenshot();
  const stripes = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
      if (r > 150 && r - g > 40 && r - b > 40) count++;
    }
    return count;
  }, plan.toString('base64'));
  expect(stripes, 'red hatch pixels of the missing model in the 2D plan').toBeGreaterThan(30);
});
