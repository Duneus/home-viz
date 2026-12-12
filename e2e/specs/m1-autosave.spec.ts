import type { Page } from '@playwright/test';
import { createProject, getBundle, openProject, unique } from '../support/import';
import { expect, test } from '../support/test';

const colour = (c: string) => (page: Page) =>
  page.evaluate((value) => {
    (
      window as unknown as {
        __hvm: { mutateDoc(l: string, r: (d: { settings: { floorColor: string } }) => void): void };
      }
    ).__hvm.mutateDoc('Floor colour', (d) => {
      d.settings.floorColor = value;
    });
  }, c);

const floorColorOnServer = async (request: import('@playwright/test').APIRequestContext, id: string) =>
  ((await getBundle(request, id)).doc as unknown as { settings: { floorColor: string } }).settings.floorColor;

const indicator = (page: Page) => page.getByTestId('save-indicator');

test('a change is saved within 1.4 s, shows "Saved", and is there after a reload', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Autosave'));
  await openProject(page, id);
  await expect(indicator(page)).toContainText('Saved');

  await colour('#112233')(page);
  await expect.poll(() => floorColorOnServer(request, id), { timeout: 1400, intervals: [100] }).toBe('#112233');
  await expect(indicator(page)).toContainText('Saved');

  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  const reloaded = await page.evaluate(
    () =>
      (window as unknown as { __hvm: { getDoc(): { settings: { floorColor: string } } } }).__hvm.getDoc().settings
        .floorColor,
  );
  expect(reloaded).toBe('#112233');
});

test('with the server unreachable: "Not saved — retrying" within 5 s, then "Saved" and the data is persisted', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Offline autosave'));
  await openProject(page, id);

  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await colour('#223344')(page);
  await expect(indicator(page)).toContainText('Not saved — retrying', { timeout: 5000 });
  expect(await floorColorOnServer(request, id)).not.toBe('#223344');

  await page.unroute('**/api/**');
  await expect(indicator(page)).toContainText('Saved', { timeout: 20_000 });
  await expect.poll(() => floorColorOnServer(request, id)).toBe('#223344');
});

test('leaving with unsaved changes asks first; once saved, leaving is free', async ({ page, request }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Leave guard'));
  await openProject(page, id);

  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await colour('#334455')(page);
  await expect(indicator(page)).toContainText('Not saved', { timeout: 5000 });

  const messages: string[] = [];
  page.once('dialog', (dialog) => {
    messages.push(dialog.message());
    void dialog.dismiss(); // stay
  });
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect.poll(() => messages.length).toBe(1);
  expect(messages[0]).toContain('Leave without saving?');
  await expect(page).toHaveURL(new RegExp(`/p/${id}$`));

  await page.unroute('**/api/**');
  await expect(indicator(page)).toContainText('Saved', { timeout: 20_000 });
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.dismiss();
  });
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(asked).toBe(false);
});

test('a project deleted in another tab: the next save says "This project no longer exists"', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  const id = await createProject(request, unique('Deleted meanwhile'));
  await openProject(page, id);
  expect((await request.delete(`/api/projects/${id}`)).status()).toBe(204);

  await colour('#445566')(page);
  await expect(page.getByTestId('banner-deleted')).toContainText('This project no longer exists');
  await expect(indicator(page)).toContainText('Project deleted');
});
