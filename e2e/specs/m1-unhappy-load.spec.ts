import fs from 'node:fs';
import path from 'node:path';
import { createProject, openProject, readFixture, seedDoc, shot, snapshot, unique, WALL } from '../support/import';
import { uploadPlan } from '../support/plan';
import { expect, test } from '../support/test';

test('server unreachable on load: a full-page message with Retry, then the project opens', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Unreachable'));
  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await page.goto(`/p/${id}`);
  const message = page.getByTestId('server-unreachable');
  await expect(message).toContainText("Can't reach the local server");
  await shot(page, 'unhappy-1-unreachable');

  await page.unroute('**/api/**');
  await message.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('server-unreachable')).toBeHidden();
});

test('plan file deleted from disk: hatched placeholder, the walls are still there and the wall tool works', async ({
  page,
  request,
}) => {
  const dataDir = process.env.HVM_E2E_DATA_DIR;
  test.skip(!dataDir, 'needs the temp data dir of the e2e server');
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Missing plan file'));
  const plan = readFixture('plan-clean.png', 'image/png');
  const uploaded = await uploadPlan(request, id, plan.buffer, { width: 1000, height: 700 });
  await seedDoc(request, id, (doc) => {
    doc.calibration = { p1: { x: 200, y: 150 }, p2: { x: 800, y: 150 }, lengthCm: 500 };
    doc.walls = { w1: WALL('w1', 0, 0, 400, 0), w2: WALL('w2', 400, 0, 400, 300) };
  });
  fs.rmSync(path.join(dataDir ?? '', 'plans', path.basename(uploaded.rasterUrl)));

  await page.goto(`/p/${id}`);
  await page.waitForFunction(
    () =>
      (window as unknown as { __hvm?: { getState(): { rasterStatus: string } } }).__hvm?.getState().rasterStatus ===
      'missing',
  );
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('plan-empty-state')).toBeHidden();
  await shot(page, 'unhappy-2-missing-plan');

  // The hatched stand-in is drawn where the plan would be (the centre of the fitted view).
  const centre = await page
    .getByTestId('plan-view')
    .locator('canvas')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      return ctx
        ? Array.from(ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data)
        : null;
    });
  expect(centre?.[3]).toBe(255); // something opaque is drawn there (an empty raster canvas is transparent)

  // The scale is set, the walls are in the document, and drawing stays possible.
  const state = await snapshot(page);
  expect(Object.keys(state.walls)).toEqual(['w1', 'w2']);
  expect(state.calibration?.lengthCm).toBe(500);
  await expect(page.getByRole('button', { name: 'Draw wall' })).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('w');
  expect((await snapshot(page)).tool).toBe('wall');
  await expect(page.getByTestId('status-scale')).toContainText('1 px = 0.83 cm');
  await openProject(page, id); // reopening works the same way
});
