import {
  clientOf,
  createProject,
  dropOnPlan,
  getBundle,
  openProject,
  pickPlan,
  readFixture,
  shot,
  snapshot,
  unique,
  waitForPlanReady,
  waitForSaved,
} from '../support/import';
import { makePlanPng } from '../support/plan';
import { expect, test } from '../support/test';

const KNOWN_WALL = { a: { x: 200, y: 150 }, b: { x: 800, y: 150 } }; // 600 px, "really" 500 cm (plan-clean.json)

const measured = async (page: import('@playwright/test').Page): Promise<number> => {
  const text = (await page.getByTestId('plan-hint').textContent()) ?? '';
  const match = /([\d.]+) cm/.exec(text);
  if (!match) throw new Error(`no distance in the hint: ${text}`);
  return Number(match[1]);
};

test('drop a plan, set the scale from a 500 cm wall, and the measure tool reads 500 cm', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Import and calibrate'));
  await openProject(page, id);
  await expect(page.getByTestId('plan-empty-state')).toBeVisible();

  // R-06: a dropped PNG is shown fitted, and the user is led straight to the scale.
  await dropOnPlan(page, readFixture('plan-clean.png', 'image/png'));
  await waitForPlanReady(page);
  await expect(page.getByTestId('plan-empty-state')).toBeHidden();
  await expect(page.getByTestId('import-progress')).toBeHidden();
  const imported = await snapshot(page);
  expect(imported.plan).toMatchObject({
    originalName: 'plan-clean.png',
    widthPx: 1000,
    heightPx: 700,
    downscaled: false,
  });
  expect(imported.tool).toBe('calibrate');
  await expect(page.getByTestId('plan-hint')).toContainText('Step 1 of 2');
  await expect(page.getByTestId('banner-set-scale')).toBeVisible();
  await shot(page, 'import-1-plan-shown');

  // R-14: before the scale is set only Calibrate, Select and Pan work.
  const wall = page.getByRole('button', { name: 'Draw wall' });
  await expect(wall).toHaveAttribute('aria-disabled', 'true');
  await wall.hover({ force: true });
  await expect(page.getByRole('tooltip')).toContainText('Set the scale first');
  await expect(page.getByTestId('status-scale')).toContainText('Scale not set');

  // R-11: click both ends of the 600 px wall, then type its real length.
  const c1 = await clientOf(page, KNOWN_WALL.a);
  const c2 = await clientOf(page, KNOWN_WALL.b);
  await page.mouse.click(c1.x, c1.y);
  await expect(page.getByTestId('plan-hint')).toContainText('Step 2 of 2');
  await page.mouse.move((c1.x + c2.x) / 2, (c1.y + c2.y) / 2);
  await page.mouse.move(c2.x, c2.y);
  await shot(page, 'import-2-rubber-band');
  await page.mouse.click(c2.x, c2.y);
  const dialog = page.getByTestId('calibrate-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('How long is this line?');
  await expect(page.getByTestId('calibrate-length')).toBeFocused();
  await page.getByTestId('calibrate-length').fill('500');
  await expect(page.getByTestId('calibrate-summary')).toContainText('1 px = 0.83 cm');
  await shot(page, 'import-3-length-prompt');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect(page.getByTestId('status-scale')).toContainText('1 px = 0.83 cm');
  await expect(page.getByTestId('banner-set-scale')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Draw wall' })).not.toHaveAttribute('aria-disabled', 'true');
  const calibrated = await snapshot(page);
  expect(calibrated.calibration?.lengthCm).toBe(500);
  expect(calibrated.historyLabels).toEqual(['Set scale']);
  expect(calibrated.tool).toBe('select');

  // R-11 AC: the basic measure tool reads 500 +- 1 cm over the same two points.
  await page.keyboard.press('m');
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.move(c2.x, c2.y);
  expect(Math.abs((await measured(page)) - 500)).toBeLessThanOrEqual(1);
  await page.mouse.click(c2.x, c2.y);
  expect(Math.abs((await measured(page)) - 500)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('plan-hint')).toContainText('(5.00 m)');
  await shot(page, 'import-4-measured');

  // The scale is saved with the project.
  await waitForSaved(page);
  await page.reload();
  await expect(page.getByTestId('status-scale')).toContainText('1 px = 0.83 cm');
  expect((await getBundle(request, id)).doc.calibration).not.toBeNull();
  expect(consoleErrors).toEqual([]);
});

test('a JPEG with EXIF orientation is shown upright', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('EXIF'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-exif6.jpg', 'image/jpeg'));
  await waitForPlanReady(page);
  // Stored 600 x 1000, orientation 6: the plan is 1000 wide and 600 tall.
  expect((await snapshot(page)).plan).toMatchObject({ widthPx: 1000, heightPx: 600 });
  const bundle = await getBundle(request, id);
  expect(bundle.plan).toMatchObject({ widthPx: 1000, heightPx: 600 });
});

test('an image over 8000 px gets a working copy of 8000 px; the original is kept (R-07)', async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  const png = await makePlanPng(page, 9000, 6000);
  const id = await createProject(request, unique('Big image'));
  await openProject(page, id);
  await pickPlan(page, { name: 'big.png', mimeType: 'image/png', buffer: png });
  await waitForPlanReady(page);
  const { plan } = await snapshot(page);
  expect(plan).toMatchObject({
    widthPx: 8000,
    heightPx: 5333,
    originalWidthPx: 9000,
    originalHeightPx: 6000,
    downscaled: true,
  });
  await expect(page.getByText('working copy was reduced to 8000 × 5333 px')).toBeVisible();
  const original = await request.get(plan?.originalUrl ?? '');
  expect((await original.body()).length).toBe(png.length);
  const raster = await request.get(plan?.rasterUrl ?? '');
  expect(raster.headers()['content-type']).toBe('image/png');
});

test('an 8000 px plan is fitted within 2 s of the drop (R-06)', async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  const png = await makePlanPng(page, 8000, 6000);
  const id = await createProject(request, unique('8000 px'));
  await openProject(page, id);
  const started = Date.now();
  await pickPlan(page, { name: 'plan-8000.png', mimeType: 'image/png', buffer: png });
  await waitForPlanReady(page);
  const ms = Date.now() - started;
  console.log(`8000x6000 PNG: from picking the file to the decoded, fitted plan: ${ms} ms`);
  expect(ms).toBeLessThan(2000);
});

test('a wrong plan can be replaced until the scale is set, not after', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Replace plan'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-noise.png', 'image/png'));
  await waitForPlanReady(page);
  expect((await snapshot(page)).plan?.originalName).toBe('plan-noise.png');
  const first = (await getBundle(request, id)).plan;

  // "Wrong plan? Replace it" sits next to Calibrate in the banner; the new file replaces the old one after one confirmation.
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('banner-secondary').click(); // runs the Import action, which opens the file picker
  await (await chooser).setFiles(readFixture('plan-clean.png', 'image/png'));
  await expect(page.getByTestId('import-replace')).toContainText('plan-clean.png');
  await shot(page, 'import-5-replace-confirm');
  await page.getByTestId('import-replace').getByRole('button', { name: 'Replace plan' }).click();
  await expect.poll(async () => (await snapshot(page)).plan?.originalName).toBe('plan-clean.png');
  await waitForPlanReady(page);
  const second = (await getBundle(request, id)).plan;
  expect(second?.id).not.toBe(first?.id);
  expect(second?.originalName).toBe('plan-clean.png');
  expect((await request.get(first?.rasterUrl ?? '')).status()).toBe(404); // the wrong plan's files are gone

  // Set the scale; from now on the plan is anchored and cannot be replaced.
  await page.evaluate(() =>
    (
      window as unknown as { __hvm: { mutateDoc(l: string, r: (d: Record<string, unknown>) => void): void } }
    ).__hvm.mutateDoc('Set scale', (d) => {
      d.calibration = { p1: { x: 200, y: 150 }, p2: { x: 800, y: 150 }, lengthCm: 500 };
    }),
  );
  await waitForSaved(page);
  await expect(page.getByTestId('banner-set-scale')).toBeHidden();
  await dropOnPlan(page, readFixture('plan-noise.png', 'image/png'));
  await expect(page.getByText("can't be replaced")).toBeVisible();
  expect((await snapshot(page)).plan?.originalName).toBe('plan-clean.png');
});

test('recalibrating shows the change in percent first, applies it as one undo step, and undo restores it', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Recalibrate'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-clean.png', 'image/png'));
  await waitForPlanReady(page);
  const c1 = await clientOf(page, KNOWN_WALL.a);
  const c2 = await clientOf(page, KNOWN_WALL.b);
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.click(c2.x, c2.y);
  await page.getByTestId('calibrate-length').fill('500');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('status-scale')).toContainText('1 px = 0.83 cm');

  // Trace something: a 300 cm wall.
  await page.evaluate(() =>
    (
      window as unknown as { __hvm: { mutateDoc(l: string, r: (d: Record<string, unknown>) => void): void } }
    ).__hvm.mutateDoc('Add wall', (d) => {
      (d.walls as Record<string, unknown>).w1 = {
        id: 'w1',
        a: { x: 0, y: 0 },
        b: { x: 300, y: 0 },
        thicknessCm: 12,
        heightCm: 260,
        source: 'manual',
        confidence: null,
        detectionRunId: null,
      };
    }),
  );

  // The scale in the status bar starts a recalibration; the same reference line is now 550 cm.
  await page.getByTestId('status-scale-button').click();
  expect((await snapshot(page)).tool).toBe('calibrate');
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.click(c2.x, c2.y);
  await expect(page.getByTestId('calibrate-dialog')).toContainText('Recalibrate');
  await page.getByTestId('calibrate-length').fill('550');
  await shot(page, 'recalibrate-1-length');
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('recalibrate-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('recalibrate-percent')).toHaveText('Everything traced from the plan grows by 10.0 %');
  await expect(dialog).toContainText('1 wall');
  await shot(page, 'recalibrate-2-confirm');
  expect((await snapshot(page)).walls.w1?.b.x).toBe(300); // nothing changes before the user agrees

  await page.getByTestId('recalibrate-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Scale changed')).toBeVisible();
  const after = await snapshot(page);
  expect(after.walls.w1?.b.x).toBeCloseTo(330, 6);
  expect(after.walls.w1?.thicknessCm).toBeCloseTo(13.2, 6);
  expect(after.historyLabels.at(-1)).toBe('Recalibrate');
  await shot(page, 'recalibrate-3-done');

  await page.getByTestId('undo').click();
  const undone = await snapshot(page);
  expect(undone.walls.w1?.b.x).toBeCloseTo(300, 6);
  expect(undone.calibration?.lengthCm).toBe(500);
});

test('Home drop zone: a plan creates a project named after the file and opens it with the plan imported', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  // The drop zone is Home's empty state: show it by hiding the (shared) project list; project creation stays real.
  await page.route('**/api/projects', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { projects: [] } }) : route.fallback(),
  );
  await page.goto('/');
  await page.getByTestId('drop-zone-input').setInputFiles(readFixture('plan-clean.png', 'image/png'));
  await expect(page).toHaveURL(/\/p\/[^/?]+$/);
  await waitForPlanReady(page);
  await expect(page.getByTestId('project-name')).toHaveText('plan-clean');
  expect((await snapshot(page)).plan?.originalName).toBe('plan-clean.png');
  await expect(page.getByTestId('banner-set-scale')).toBeVisible();
});

test('Home drop zone: a file that is not a plan is refused before any project is created', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const created: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/projects')) created.push(r.url());
  });
  await page.route('**/api/projects', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { projects: [] } }) : route.fallback(),
  );
  await page.goto('/');
  await page.getByTestId('drop-zone-input').setInputFiles(readFixture('not-image.png', 'image/png'));
  await expect(page.getByText("isn't a supported plan file")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  expect(created).toEqual([]);
});
