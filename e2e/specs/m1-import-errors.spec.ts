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

test('files that cannot be plans are refused with the reason, inline, and nothing is stored', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Bad files'));
  await openProject(page, id);
  const message = page.getByTestId('import-error-message');

  // A text file renamed .png: unsupported, and the supported formats are listed.
  await pickPlan(page, readFixture('not-image.png', 'image/png'));
  await expect(message).toContainText("isn't a supported plan file");
  await expect(message).toContainText('PNG, JPG, WebP or PDF');
  await shot(page, 'errors-1-unsupported');
  await page.getByText('Close', { exact: true }).click();
  await expect(page.getByTestId('import-error')).toBeHidden();

  // A PNG whose pixel data is cut off: its header is fine, decoding is not.
  await pickPlan(page, readFixture('truncated.png', 'image/png'));
  await expect(message).toHaveText("This image couldn't be read.");
  await shot(page, 'errors-2-unreadable');
  await page.getByText('Close', { exact: true }).click();

  // 20000 x 20000 px: refused from the header alone, with the size shown.
  await pickPlan(page, readFixture('huge-header.png', 'image/png'));
  await expect(message).toContainText('20000 × 20000 px');
  await expect(message).toContainText('400 megapixels');
  await expect(message).toContainText('limit is 150 megapixels');
  await shot(page, 'errors-3-too-large');
  await page.getByText('Close', { exact: true }).click();

  // A PDF with a .png name: the content wins, and the user is told how to fix the name.
  const pdf = readFixture('plan-2pages.pdf', 'image/png');
  await pickPlan(page, { ...pdf, name: 'plan.png' });
  await expect(message).toContainText('ends in .png but is really a PDF');
  await page.getByText('Close', { exact: true }).click();

  // Nothing was stored, and the project is exactly as it was.
  const bundle = await getBundle(request, id);
  expect(bundle.plan).toBeNull();
  expect(bundle.project).toMatchObject({ hasPlan: false, thumbnailUrl: null });
  const state = await snapshot(page);
  expect(state.plan).toBeNull();
  expect(state.rasterStatus).toBe('none');
  await expect(page.getByTestId('plan-empty-state')).toBeVisible();

  // After the errors the next, valid file simply works: "Choose another file" opens the picker.
  await pickPlan(page, readFixture('truncated.png', 'image/png'));
  await expect(message).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose another file' }).click();
  await (await chooser).setFiles(readFixture('plan-clean.png', 'image/png'));
  await waitForPlanReady(page);
  expect((await snapshot(page)).plan?.originalName).toBe('plan-clean.png');

  // The only console noise allowed is the browser's own report of the image it could not decode.
  expect(consoleErrors.filter((e) => !/decode|truncated|Failed to load resource/i.test(e))).toEqual([]);
});

test('the server refusing an upload is reported inline too (nothing stored)', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Server says no'));
  await openProject(page, id);
  await page.route(`**/api/projects/${id}/plan`, (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'FILE_INVALID', message: 'The working raster does not match its size.' } }),
    }),
  );
  await pickPlan(page, readFixture('plan-clean.png', 'image/png'));
  await expect(page.getByTestId('import-error-message')).toContainText('The working raster does not match its size.');
  expect((await snapshot(page)).plan).toBeNull();
});

test('when the server is down during the upload the user is told so', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Server down'));
  await openProject(page, id);
  await page.route(`**/api/projects/${id}/plan`, (route) => route.abort('connectionrefused'));
  await pickPlan(page, readFixture('plan-clean.png', 'image/png'));
  await expect(page.getByTestId('import-error-message')).toContainText("Can't reach the local server");
  expect((await getBundle(request, id)).plan).toBeNull();
});
