import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../support/test';

// Specs share the project list and the data dir with other specs (A§9.6): each test creates its own uniquely named
// projects and never asserts emptiness or absolute counts.

const uniqueName = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const card = (page: Page, name: string): Locator => page.getByTestId('project-card').filter({ hasText: name });

async function openNewProjectDialog(page: Page): Promise<Locator> {
  // With projects: the "New project" card. Empty list: the drop zone's "Start with an empty project".
  await page
    .getByTestId('new-project-card')
    .or(page.getByRole('button', { name: 'Start with an empty project' }))
    .click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  // The native <dialog> is modal and its name field focused before anything is typed or pressed.
  await expect(dialog).toHaveJSProperty('open', true);
  await expect(dialog.getByLabel('Project name')).toBeFocused();
  return dialog;
}

async function createProject(page: Page, name: string): Promise<string> {
  await page.goto('/');
  const dialog = await openNewProjectDialog(page);
  await dialog.getByLabel('Project name').fill(name);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/p\/[^/?]+$/);
  return new URL(page.url()).pathname.split('/').pop() ?? '';
}

async function chooseFromCardMenu(page: Page, name: string, item: 'Rename' | 'Delete') {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('create, rename and delete a project; the list survives a reload', async ({ page, request, consoleErrors }) => {
  const name = uniqueName('Flat on Długa');
  const renamed = `${name} (renamed)`;

  // Create: opens the workspace route and the server made "Layout 1" (R-01).
  const id = await createProject(page, name);
  const bundle = await (await request.get(`/api/projects/${id}`)).json();
  expect(bundle.project.name).toBe(name);
  expect(Object.values<{ name: string }>(bundle.doc.layouts).map((l) => l.name)).toContain('Layout 1');

  // The new project is on Home, and still there after a reload.
  await page.goto('/');
  await expect(card(page, name)).toBeVisible();
  await expect(card(page, name).getByRole('link')).toHaveAttribute('href', `/p/${id}`);
  await page.reload();
  await expect(card(page, name)).toBeVisible();

  // Rename (the dialog starts with the current name).
  await chooseFromCardMenu(page, name, 'Rename');
  const renameDialog = page.getByRole('dialog', { name: 'Rename project' });
  await expect(renameDialog.getByLabel('Project name')).toHaveValue(name);
  await renameDialog.getByLabel('Project name').fill(renamed);
  await renameDialog.getByLabel('Project name').press('Enter');
  await expect(renameDialog).toBeHidden();
  await expect(card(page, renamed)).toBeVisible();
  await page.reload();
  await expect(card(page, renamed)).toBeVisible();
  expect((await (await request.get(`/api/projects/${id}`)).json()).project.name).toBe(renamed);

  // Delete: the confirmation names the project; Cancel keeps it.
  await chooseFromCardMenu(page, renamed, 'Delete');
  const deleteDialog = page.getByTestId('delete-dialog');
  await expect(deleteDialog).toContainText(renamed);
  await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(deleteDialog).toBeHidden();
  await expect(card(page, renamed)).toBeVisible();

  await chooseFromCardMenu(page, renamed, 'Delete');
  await expect(page.getByTestId('delete-dialog')).toContainText(renamed);
  await page.getByTestId('delete-dialog').getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByTestId('delete-dialog')).toBeHidden();
  await expect(card(page, renamed)).toHaveCount(0);
  expect((await request.get(`/api/projects/${id}`)).status()).toBe(404);
  await page.reload();
  await expect(page.getByTestId('project-card').or(page.getByTestId('empty-state')).first()).toBeVisible();
  await expect(card(page, renamed)).toHaveCount(0);

  expect(consoleErrors).toEqual([]);
});

test('the new-project dialog validates the name and closes with Esc', async ({ page, request }) => {
  await page.goto('/');

  let dialog = await openNewProjectDialog(page);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Give the project a name.');
  await expect(dialog).toBeVisible();

  const tooLong = 'x'.repeat(81);
  await dialog.getByLabel('Project name').fill(tooLong);
  await expect(dialog.getByRole('alert')).toContainText('80 characters or fewer');
  await expect(dialog.getByRole('button', { name: 'Create project' })).toBeDisabled();

  await dialog.getByLabel('Project name').press('Escape');
  await expect(dialog).toBeHidden();

  // Reopening starts fresh.
  dialog = await openNewProjectDialog(page);
  await expect(dialog.getByLabel('Project name')).toHaveValue('');
  await dialog.getByLabel('Project name').press('Escape');
  await expect(dialog).toBeHidden();

  // Nothing was created (the list is shared with other specs, so look for the rejected name, not at the count).
  const { projects } = await (await request.get('/api/projects')).json();
  expect(projects.map((p: { name: string }) => p.name)).not.toContain(tooLong);
});

test('an unreachable server shows the full-page message and Retry recovers', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Can't reach the local server" })).toBeVisible();
  await expect(page.getByText('pnpm dev')).toBeVisible();

  // Still down: Retry stays on the message.
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: "Can't reach the local server" })).toBeVisible();

  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: "Can't reach the local server" })).toBeHidden();
  await expect(page.getByTestId('new-project-card').or(page.getByTestId('empty-state')).first()).toBeVisible();
});

test('an empty project list shows the first-project state with a drop zone', async ({ page }) => {
  await page.route('**/api/projects', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { projects: [] } }) : route.fallback(),
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeVisible();
  const zone = page.getByTestId('drop-zone');
  await expect(zone).toContainText('Drop a floor plan here');
  await expect(zone.getByRole('button', { name: 'Browse…' })).toBeVisible();

  await zone.getByRole('button', { name: 'Start with an empty project' }).click();
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
});

test('unknown paths show a not-found page that links back to Home', async ({ page }) => {
  await page.goto('/p/a/b');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to projects' }).click();
  await expect(page).toHaveURL(/\/$/);
});
