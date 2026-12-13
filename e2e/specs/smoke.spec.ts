import { placementsOf } from '../support/furnish';
import { clientOf, pickPlan, readFixture, unique, waitForPlanReady } from '../support/import';
import { expect, test } from '../support/test';
import { settled, stat, view3d } from '../support/view3d';

// N-07: Safari and Firefox get a smoke test (the WebKit and Firefox projects run only `@smoke`): Home, a new project,
// a plan imported and calibrated, an item added, and the item visible in the 3D view. `pnpm e2e:smoke`.
test.use({ viewport: { width: 1280, height: 800 } });

test('@smoke Home, new project, import and calibrate a plan, add an item, see it in 3D', async ({
  page,
  consoleErrors,
}) => {
  test.setTimeout(90_000);
  const name = unique('Smoke');

  await page.goto('/');
  await page
    .getByTestId('new-project-card')
    .or(page.getByRole('button', { name: 'Start with an empty project' }))
    .click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByLabel('Project name').fill(name);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/p\/[^/?]+$/);
  await expect(page.getByTestId('workspace')).toBeVisible();

  await pickPlan(page, readFixture('plan-clean.png', 'image/png'));
  await waitForPlanReady(page);
  const a = await clientOf(page, { x: 200, y: 150 });
  const b = await clientOf(page, { x: 800, y: 150 }); // 600 px, really 500 cm
  await page.mouse.click(a.x, a.y);
  await page.mouse.move(b.x, b.y);
  await page.mouse.click(b.x, b.y);
  await page.getByTestId('calibrate-length').fill('500');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('status-scale')).toContainText('1 px = 0.83 cm');

  await page.getByTestId('step-furnish').click();
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await page.getByTestId('catalog-sofa').click();
  await expect.poll(async () => (await placementsOf(page)).map((p) => p.name)).toEqual(['Sofa']);

  // 3D: the pane draws frames and the sofa is part of the scene. Where WebGL is unavailable the pane says so and 2D
  // keeps working; the smoke browsers must draw it, so that would fail this test on purpose.
  await expect(view3d(page)).toBeVisible();
  await settled(page);
  await expect.poll(async () => Number(await stat(page, 'item-boxes-instances'))).toBeGreaterThan(0);
  await expect(page.getByTestId('view3d-unavailable')).toHaveCount(0);

  await expect(page.getByTestId('save-indicator')).toHaveAttribute('data-status', 'saved', { timeout: 10_000 });
  expect(consoleErrors.filter((e) => !/WebGL|GPU|ReadPixels/i.test(e))).toEqual([]);
});
