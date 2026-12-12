import {
  clientOf,
  createProject,
  openProject,
  pickPlan,
  readFixture,
  shot,
  unique,
  waitForPlanReady,
} from '../support/import';
import { expect, test } from '../support/test';

// R-19: a plan with no walls in it ends Failed with concrete suggestions and a way out ("Draw walls manually").
test.use({ viewport: { width: 1440, height: 860 } });

test('a noise image fails with the mask preview, suggestions and "Draw walls manually"', async ({
  page,
  request,
  consoleErrors,
}) => {
  const id = await createProject(request, unique('Detect failed'));
  await openProject(page, id);
  await pickPlan(page, readFixture('plan-noise.png', 'image/png'));
  await waitForPlanReady(page);

  const c1 = await clientOf(page, { x: 100, y: 100 });
  const c2 = await clientOf(page, { x: 500, y: 100 });
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.move(c2.x, c2.y);
  await page.mouse.click(c2.x, c2.y);
  await page.getByTestId('calibrate-length').fill('400');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('banner-set-scale')).toBeHidden();

  await page.getByRole('button', { name: 'Detect walls' }).first().click();
  await page.getByTestId('detect-run').click();
  const review = page.getByTestId('proposal-review');
  await expect(review).toBeVisible({ timeout: 30_000 });
  await expect(review).toHaveAttribute('data-outcome', 'failed');
  await expect(page.getByTestId('failure-reason')).toBeVisible();
  await expect(page.getByTestId('failure-suggestions')).toBeVisible();
  await expect(page.getByTestId('detect-show-mask')).toBeChecked(); // the mask preview is on for a failure
  await shot(page, 'detect-failed');

  // nothing was written, and the document is untouched
  const walls = await page.evaluate(
    () => Object.keys((window as never as { __hvm: { getDoc(): { walls: object } } }).__hvm.getDoc().walls).length,
  );
  expect(walls).toBe(0);

  await page.getByTestId('draw-manually').click();
  await expect(review).toBeHidden();
  expect(
    await page.evaluate(() => (window as never as { __hvm: { getState(): { tool: string } } }).__hvm.getState().tool),
  ).toBe('wall');
  expect(consoleErrors).toEqual([]);
});
