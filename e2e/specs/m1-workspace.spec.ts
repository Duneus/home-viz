import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { type HvmWindow, makePlanPng, uploadPlan } from '../support/plan';
import { expect, test } from '../support/test';

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Set HVM_SHOTS_DIR to keep screenshots of the states below for a visual review. */
async function shot(page: Page, name: string) {
  const dir = process.env.HVM_SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

const state = (page: Page) => page.evaluate(() => (window as unknown as HvmWindow).__hvm.getState());

async function createViaApi(request: import('@playwright/test').APIRequestContext, name: string): Promise<string> {
  const res = await request.post('/api/projects', { data: { name } });
  expect(res.ok()).toBe(true);
  return (await res.json()).project.id;
}

test('creating a project on Home lands in a working workspace', async ({ page, consoleErrors }) => {
  const name = unique('Workspace smoke');
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  await page
    .getByTestId('new-project-card')
    .or(page.getByRole('button', { name: 'Start with an empty project' }))
    .click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByLabel('Project name').fill(name);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/p\/[^/?]+$/);

  // Chrome: header, tabs, toolbar, empty plan state, status bar, save state.
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('project-name')).toHaveText(name);
  await expect(page.getByRole('tab', { name: /Plan setup/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /Furnish/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('toolbar')).toBeVisible();
  await expect(page.getByTestId('plan-empty-state')).toContainText('Drop a floor plan');
  await expect(page.getByTestId('status-bar')).toBeVisible();
  await expect(page.getByTestId('save-indicator')).toContainText('Saved');
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await shot(page, '01-empty-workspace');

  // R-14: without a plan the drawing tools explain themselves; Select and Pan work.
  const wall = page.getByRole('button', { name: 'Draw wall' });
  await expect(wall).toHaveAttribute('aria-disabled', 'true');
  await wall.hover({ force: true }); // disabled tools ignore pointer events; their wrapper shows the tooltip
  await expect(page.getByRole('tooltip')).toContainText('Import a plan first');
  await page.getByRole('button', { name: 'Pan' }).click();
  expect((await state(page)).tool).toBe('pan');
  await page.keyboard.press('v');
  expect((await state(page)).tool).toBe('select');

  // The empty project is fitted on open and the camera is persisted as view state.
  await expect.poll(async () => (await state(page)).view.camera2D).not.toBeNull();

  // Keyboard: 3 = 3D only, 2 = split, 1 = back; '?' opens the shortcut overlay and Esc closes it.
  await page.keyboard.press('2');
  await expect(page.getByTestId('split-pane')).toBeVisible();
  await shot(page, '02-split');
  await page.keyboard.press('1');
  await expect(page.getByTestId('split-pane')).toBeHidden();
  await page.keyboard.press('Shift+?');
  await expect(page.getByTestId('shortcut-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcut-overlay')).toBeHidden();

  expect(consoleErrors.filter((e) => !/WebGL|GPU/i.test(e))).toEqual([]);
});

test('an 8000 px plan: fit to view within 3 s, then pan and zoom (R-28)', async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  const size = { width: 8000, height: 6000 };
  const png = await makePlanPng(page, size.width, size.height);
  const id = await createViaApi(request, unique('Big plan'));
  await uploadPlan(request, id, png, size);

  const started = Date.now();
  await page.goto(`/p/${id}`);
  await page.waitForFunction(() => {
    const s = (window as unknown as HvmWindow).__hvm?.getState();
    return s?.rasterStatus === 'ready' && s.view.camera2D !== null;
  });
  const fitMs = Date.now() - started;
  console.log(`8000x6000 plan: navigation to fitted view with raster decoded: ${fitMs} ms`);
  expect(fitMs).toBeLessThan(3000);

  const cam = (await state(page)).view.camera2D;
  if (!cam) throw new Error('no camera');
  // Fitted: centred on the raster, zoom below 100 %.
  expect(cam.cx).toBeCloseTo(4000, 0);
  expect(cam.cy).toBeCloseTo(3000, 0);
  expect(cam.zoom).toBeLessThan(0.3);
  await expect(page.getByTestId('plan-empty-state')).toBeHidden();
  await expect(page.getByTestId('status-zoom')).toHaveText(`${Math.round(cam.zoom * 100)} %`);
  await shot(page, '03-big-plan-fit');

  // Mouse wheel zooms around the cursor: the raster point under the pointer stays put.
  const canvas = page.getByTestId('plan-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const px = box.x + box.width * 0.3;
  const py = box.y + box.height * 0.4;
  const worldAt = (cam2: { cx: number; cy: number; zoom: number }) => ({
    x: cam2.cx + (px - box.x - box.width / 2) / cam2.zoom,
    y: cam2.cy + (py - box.y - box.height / 2) / cam2.zoom,
  });
  const before = worldAt(cam);
  await page.mouse.move(px, py);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await state(page)).view.camera2D?.zoom ?? 0).toBeGreaterThan(cam.zoom * 1.2);
  const zoomed = (await state(page)).view.camera2D;
  if (!zoomed) throw new Error('no camera');
  const after = worldAt(zoomed);
  const tolerance = 1 / zoomed.zoom; // within one screen px
  expect(Math.abs(after.x - before.x)).toBeLessThan(tolerance);
  expect(Math.abs(after.y - before.y)).toBeLessThan(tolerance);

  // Space + drag pans.
  await page.keyboard.down('Space');
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.move(px + 120, py + 60, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const panned = (await state(page)).view.camera2D;
  if (!panned) throw new Error('no camera');
  expect(panned.cx).toBeCloseTo(zoomed.cx - 120 / zoomed.zoom, 0);
  expect(panned.cy).toBeCloseTo(zoomed.cy - 60 / zoomed.zoom, 0);
  expect(panned.zoom).toBeCloseTo(zoomed.zoom, 6);

  // F fits again, and the test hook maps world points onto the canvas.
  await page.keyboard.press('f');
  await expect
    .poll(async () => Math.round(((await state(page)).view.camera2D?.zoom ?? 0) * 1000))
    .toBe(Math.round(cam.zoom * 1000));
  const origin = await page.evaluate(() =>
    (window as unknown as HvmWindow).__hvm.worldToClient('plan', { x: 0, y: 0 }),
  );
  expect(origin?.x).toBeGreaterThan(box.x);
  expect(origin?.y).toBeGreaterThan(box.y);
});

test('a missing plan file shows the hatched placeholder and the workspace keeps working', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  const png = await makePlanPng(page, 1200, 800);
  const id = await createViaApi(request, unique('Missing plan'));
  const plan = await uploadPlan(request, id, png, { width: 1200, height: 800 });
  const dir = process.env.HVM_E2E_DATA_DIR;
  test.skip(!dir, 'needs the temp data dir of the e2e server');
  const file = path.join(dir ?? '', 'plans', path.basename((plan as unknown as { rasterUrl: string }).rasterUrl));
  fs.rmSync(file);

  await page.goto(`/p/${id}`);
  await page.waitForFunction(() => (window as unknown as HvmWindow).__hvm?.getState().rasterStatus === 'missing');
  await expect(page.getByTestId('workspace')).toBeVisible();
  expect((await state(page)).view.camera2D).not.toBeNull();
  await shot(page, '04-missing-plan');
  await page.keyboard.press('c'); // Calibrate stays available with a plan record
  expect((await state(page)).tool).toBe('calibrate');
});

test('a project deleted in another tab: the next save shows the banner and the indicator says so', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createViaApi(request, unique('Doomed'));
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
  expect((await request.delete(`/api/projects/${id}`)).status()).toBe(204);

  await page.evaluate(() =>
    (window as unknown as HvmWindow).__hvm.mutateDoc('Change', (d) => {
      (d.settings as { floorColor: string }).floorColor = '#112233';
    }),
  );
  await expect(page.getByTestId('banner-deleted')).toContainText('This project no longer exists');
  await expect(page.getByTestId('save-indicator')).toContainText('Project deleted');
  await shot(page, '05-deleted');
});
