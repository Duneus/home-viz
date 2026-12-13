import type { Page } from '@playwright/test';
import { seedFurnishProject } from '../support/furnish';
import { createProject, getBundle, openProject, snapshot, unique } from '../support/import';
import { expect, test } from '../support/test';

// WP-60: the file-size limits (the other unhappy paths of the plan live with their features: corrupt and huge-pixel
// images in m1-import-errors, a multi-page PDF in m1-import-pdf, a corrupt GLB in m7-glb, a failed detection in
// m3-detect-failed, a server that goes away in m1-autosave, a deleted project in m1-autosave). The files here are
// built inside the page (zero-filled, a byte over the limit), so no big fixture is committed.
test.use({ viewport: { width: 1280, height: 800 } });

/** Puts a zero-filled file of `bytes` bytes into the file input `testId`, the way the browser's picker does. */
async function chooseBigFile(page: Page, testId: string, name: string, bytes: number): Promise<void> {
  await page.evaluate(
    ({ testId, name, bytes }) => {
      const input = document.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);
      if (!input) throw new Error(`no input ${testId}`);
      const transfer = new DataTransfer();
      transfer.items.add(new File([new ArrayBuffer(bytes)], name));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { testId, name, bytes },
  );
}

test('a plan file over the size limit is refused before anything is read or uploaded', async ({ page, request }) => {
  const id = await createProject(request, unique('Big plan'));
  await openProject(page, id);
  await expect(page.getByTestId('plan-empty-state')).toBeVisible();

  await chooseBigFile(page, 'plan-file-input', 'huge-plan.png', 100 * 1024 ** 2 + 1);
  const message = page.getByTestId('import-error-message');
  await expect(message).toContainText('This file is 100.0 MB');
  await expect(message).toContainText('Plans can be at most 100.0 MB');

  expect((await getBundle(request, id)).plan).toBeNull();
  expect((await snapshot(page)).plan).toBeNull();
  await expect(page.getByTestId('plan-empty-state')).toBeVisible();
});

test('a 3D model file over the size limit is refused in the import dialog and nothing is stored', async ({
  page,
  request,
}) => {
  const id = await seedFurnishProject(request, unique('Big model'));
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('items-panel')).toBeVisible();

  await page.getByTestId('items-tab-library').click();
  await page.getByTestId('upload-glb').click();
  await expect(page.getByTestId('glb-import-dialog')).toBeVisible();
  await chooseBigFile(page, 'glb-file-input', 'huge-model.glb', 50 * 1024 ** 2 + 1);
  await expect(page.getByTestId('glb-error')).toContainText('the limit is 50 MB');
  await expect(page.getByTestId('glb-error')).toContainText('Nothing was saved');

  // the library is shared with other specs: look for this file's name, not at the count
  const { items } = (await (await request.get('/api/library')).json()) as { items: { name: string }[] };
  expect(items.map((i) => i.name.toLowerCase()).filter((n) => n.includes('huge'))).toEqual([]);
});
