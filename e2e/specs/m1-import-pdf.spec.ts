import {
  createProject,
  getBundle,
  openProject,
  pickPlan,
  readFixture,
  shot,
  snapshot,
  unique,
  waitForPlanReady,
} from '../support/import';
import { expect, test } from '../support/test';

test('a 2-page PDF: page 1 becomes the plan, with "Using page 1 of 2" (R-08)', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('PDF plan'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-2pages.pdf', 'application/pdf'));
  await waitForPlanReady(page);

  await expect(page.getByText('Using page 1 of 2')).toBeVisible();
  const { plan } = await snapshot(page);
  // A4 (595 x 842 pt) at 300 DPI.
  expect(plan).toMatchObject({ originalName: 'plan-2pages.pdf', pdfPageCount: 2, downscaled: false });
  expect(plan?.widthPx).toBeGreaterThanOrEqual(2478);
  expect(plan?.widthPx).toBeLessThanOrEqual(2480);
  expect(plan?.heightPx).toBeGreaterThanOrEqual(3507);
  expect(plan?.heightPx).toBeLessThanOrEqual(3509);
  await shot(page, 'pdf-1-page-1');

  // Both files are stored: the PDF untouched, and a PNG as the working raster.
  const bundle = await getBundle(request, id);
  expect(bundle.plan?.rasterUrl).not.toBe((await snapshot(page)).plan?.originalUrl);
  const original = await request.get(plan?.originalUrl ?? '');
  expect((await original.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(original.headers()['content-type']).toBe('application/pdf');

  // The raster is page 1 (mostly white, with walls), not page 2 (mostly black), drawn on a white background.
  const raster = await request.get(plan?.rasterUrl ?? '');
  expect(raster.headers()['content-type']).toBe('image/png');
  const stats = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4 * 97) if ((data[i] ?? 255) < 100) dark++;
    return { dark, samples: Math.ceil(data.length / (4 * 97)), corner: [data[0], data[1], data[2], data[3]] };
  }, plan?.rasterUrl ?? '');
  expect(stats.corner).toEqual([255, 255, 255, 255]);
  expect(stats.dark).toBeGreaterThan(50);
  expect(stats.dark / stats.samples).toBeLessThan(0.2);
  expect(consoleErrors).toEqual([]);
});

test('a PDF is offered the same replace and calibrate flow as an image', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('PDF calibrate'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-2pages.pdf', 'application/pdf'));
  await waitForPlanReady(page);
  await expect(page.getByTestId('banner-set-scale')).toBeVisible();
  expect((await snapshot(page)).tool).toBe('calibrate');
});
