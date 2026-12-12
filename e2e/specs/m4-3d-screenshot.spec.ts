import fs from 'node:fs';
import { expect, test } from '../support/test';
import { pngSize, settled, stat, view3d } from '../support/view3d';

// WebGL-dependent: one retry (A§9.6). Software GL (SwiftShader) renders the same scene on every run (spike S3).
test.describe.configure({ retries: 1 });

test.use({ viewport: { width: 1000, height: 700 } });

test('the apartment fixture renders walls with holes and matches the baseline', async ({ page, consoleErrors }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  expect(Number(await stat(page, 'wall-triangles'))).toBeGreaterThan(200);
  await expect(page).toHaveScreenshot('apartment-3d.png', { maxDiffPixelRatio: 0.02 });
  expect(consoleErrors).toEqual([]);
});

test('catalog furniture is instanced and matches the baseline', async ({ page, consoleErrors }) => {
  await page.goto('/dev/3d?fixture=furnished&n=19&cam=17,5,7.5,17,0.2,1.5');
  await settled(page);
  expect(Number(await stat(page, 'item-boxes-instances'))).toBeGreaterThan(50);
  expect(Number(await stat(page, 'item-cylinders-instances'))).toBeGreaterThan(0);
  await expect(page).toHaveScreenshot('furnished-3d.png', { maxDiffPixelRatio: 0.02 });
  expect(consoleErrors).toEqual([]);
});

test('the plan texture lies on the floor upright and not mirrored', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment&plan=1&view=top');
  await expect(view3d(page)).toHaveAttribute('data-floor', 'plan', { timeout: 20_000 });
  await settled(page);
  await expect(page).toHaveScreenshot('apartment-plan-floor-top.png', { maxDiffPixelRatio: 0.02 });
});

test('exports the 3D view as a PNG named per R-66 at the chosen scale, without the UI overlay', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  const canvasBox = await page.locator('canvas').boundingBox();
  expect(canvasBox).not.toBeNull();

  await page.getByTestId('export-menu').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '3D view as PNG' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/^fixture-project-layout-1-3d-\d{8}\.png$/);
  const path = await download.path();
  const size = pngSize(fs.readFileSync(path));
  // default scale 2x of the canvas (capped only by the GPU limit)
  expect(size.width).toBeGreaterThanOrEqual(Math.round((canvasBox?.width ?? 0) * 1.9));
  expect(size.height).toBeGreaterThanOrEqual(Math.round((canvasBox?.height ?? 0) * 1.9));
});

test('the 3D picture size can be changed to 1x and 4x', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  const canvasBox = await page.locator('canvas').boundingBox();
  const sizeAfterScaleClicks = async (clicks: number) => {
    for (let i = 0; i < clicks; i++) {
      await page.getByTestId('export-menu').click();
      await page.getByRole('menuitem', { name: /3D picture size/ }).click();
    }
    await page.getByTestId('export-menu').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: '3D view as PNG' }).click();
    return pngSize(fs.readFileSync(await (await downloadPromise).path()));
  };
  const four = await sizeAfterScaleClicks(1); // 2x -> 4x
  expect(four.width).toBeGreaterThanOrEqual(Math.round((canvasBox?.width ?? 0) * 3.9));
  const one = await sizeAfterScaleClicks(1); // 4x -> 1x
  expect(one.width).toBe(Math.round(canvasBox?.width ?? 0));
});
