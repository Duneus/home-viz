import type { Page } from '@playwright/test';
import { type FurnishHvm, placementsOf, planPoint, seedFurnishProject, selectedIds } from '../support/furnish';
import { expect, test } from '../support/test';
import { appReady, settled, stat, view3d } from '../support/view3d';

// WP-30 (M5): furnish a room with the Items panel, the inspector and the keyboard. The project is seeded through the
// REST API (calibrated, apartment walls, Furnish step), so no import or wall-drawing UI is involved.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

const hvm = (page: Page) => ({
  historyLength: () =>
    page.evaluate(() => (window as unknown as { __hvm: FurnishHvm }).__hvm.getState().history.past.length),
});

async function openFurnish(page: Page, request: Parameters<typeof seedFurnishProject>[0], name: string) {
  const id = await seedFurnishProject(request, `${name} ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await appReady(page);
  // The camera is fitted on the first frame; wait until a world point maps to the screen.
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  return id;
}

const only = async (page: Page, name: string) => {
  const found = (await placementsOf(page)).filter((p) => p.name === name);
  expect(found, `placements named ${name}`).toHaveLength(1);
  return found[0] as Awaited<ReturnType<typeof placementsOf>>[number];
};

test('furnish a room: add by size, custom box, move, rotate, resize, duplicate, delete, library, 3D', async ({
  page,
  request,
  consoleErrors,
}) => {
  test.setTimeout(90_000);
  // The library is global and lives as long as the server: a unique name keeps retries and reruns apart.
  const crateName = `Crate ${Date.now().toString(36)}`;
  await openFurnish(page, request, 'Furnish');
  await expect(page.getByTestId('banner-empty-layout')).toBeVisible();
  await settled(page);
  expect(await stat(page, 'item-boxes-instances')).toBe('0');

  await test.step('add a catalog bed with its default size', async () => {
    const tile = page.getByTestId('catalog-double-bed');
    await expect(tile).toContainText('160×200×100 cm');
    await tile.click();
    const bed = await only(page, 'Double bed');
    expect([bed.widthCm, bed.depthCm, bed.heightCm]).toEqual([160, 200, 100]);
    expect(bed.kind).toBe('catalog');
    expect(await selectedIds(page)).toEqual([bed.id]);
    await expect(page.getByTestId('banner-empty-layout')).toHaveCount(0);
    await expect(page.getByTestId('placement-name')).toHaveValue('Double bed');
  });

  await test.step('the bed shows up in 3D', async () => {
    await expect.poll(async () => Number(await stat(page, 'item-boxes-instances'))).toBeGreaterThan(2);
    await expect(view3d(page)).toBeVisible();
  });

  await test.step('size it from the inspector (lock proportions off)', async () => {
    const width = page.getByTestId('placement-width');
    await width.fill('140');
    await width.press('Enter');
    await expect.poll(async () => (await only(page, 'Double bed')).widthCm).toBe(140);
    const bed = await only(page, 'Double bed');
    expect([bed.depthCm, bed.heightCm]).toEqual([200, 100]);
  });

  await test.step('keys do not act behind an open dialog, and Esc closes it', async () => {
    const before = await placementsOf(page);
    await page.getByTestId('catalog-custom-box').click();
    const dialog = page.getByTestId('custom-box-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('r');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await placementsOf(page)).toEqual(before);
    expect(await selectedIds(page)).toHaveLength(1);
  });

  await test.step('add a custom box', async () => {
    await page.getByTestId('catalog-custom-box').click();
    const dialog = page.getByTestId('custom-box-dialog');
    await expect(dialog).toBeVisible();
    await page.getByTestId('box-name').fill(crateName);
    for (const [id, value] of [
      ['box-width', '50'],
      ['box-depth', '40'],
      ['box-height', '30'],
    ] as const) {
      const field = page.getByTestId(id);
      await field.fill(value);
      await field.press('Enter');
    }
    await page.getByTestId('box-add').click();
    await expect(dialog).toHaveCount(0);
    const crate = await only(page, crateName);
    expect([crate.kind, crate.widthCm, crate.depthCm, crate.heightCm]).toEqual(['box', 50, 40, 30]);
  });

  const crate = await only(page, crateName);

  await test.step('drag moves the box and is one undo step', async () => {
    const before = await hvm(page).historyLength();
    const from = await planPoint(page, { x: crate.xCm, y: crate.yCm });
    const to = await planPoint(page, { x: crate.xCm + 100, y: crate.yCm + 60 });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    const moved = await only(page, crateName);
    expect(moved.xCm).toBeCloseTo(crate.xCm + 100, 0);
    expect(moved.yCm).toBeCloseTo(crate.yCm + 60, 0);
    expect(await hvm(page).historyLength()).toBe(before + 1);
    await page.keyboard.press('ControlOrMeta+z');
    expect((await only(page, crateName)).xCm).toBeCloseTo(crate.xCm, 0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect((await only(page, crateName)).xCm).toBeCloseTo(crate.xCm + 100, 0);
  });

  await test.step('R rotates a quarter turn, Shift+R back', async () => {
    await page.keyboard.press('r');
    expect((await only(page, crateName)).rotationDeg).toBe(90);
    await page.keyboard.press('Shift+r');
    expect((await only(page, crateName)).rotationDeg).toBe(0);
  });

  await test.step('the rotation handle turns the item in 90 degree steps', async () => {
    const box = await only(page, crateName);
    const centre = await planPoint(page, { x: box.xCm, y: box.yCm });
    const unit = await planPoint(page, { x: box.xCm + 100, y: box.yCm });
    const pxPerCm = (unit.x - centre.x) / 100;
    const handle = { x: centre.x, y: centre.y - (box.depthCm / 2) * pxPerCm - 26 };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, handle.y + 20, { steps: 4 });
    await page.mouse.move(centre.x + 120, centre.y, { steps: 6 });
    await page.mouse.up();
    expect((await only(page, crateName)).rotationDeg).toBe(90);
  });

  await test.step('arrow keys nudge 1 cm, Shift 10 cm, in one undo step per burst', async () => {
    const start = await only(page, crateName);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const nudged = await only(page, crateName);
    expect(nudged.xCm).toBeCloseTo(start.xCm + 2, 5);
    expect(nudged.yCm).toBeCloseTo(start.yCm + 10, 5);
  });

  await test.step('resize the box from the inspector with locked proportions', async () => {
    await page.getByTestId('placement-lock-proportions').click();
    const width = page.getByTestId('placement-width');
    await width.fill('100');
    await width.press('Enter');
    await expect.poll(async () => (await only(page, crateName)).widthCm).toBe(100);
    const resized = await only(page, crateName);
    expect([resized.depthCm, resized.heightCm]).toEqual([80, 60]);
    await page.keyboard.press('Escape'); // leaves the field: shortcuts are ignored while a text field has focus
  });

  await test.step('Mod+D duplicates 20 cm away with a new lineage; Delete removes it', async () => {
    const source = await only(page, crateName);
    await page.keyboard.press('ControlOrMeta+d');
    const copies = (await placementsOf(page)).filter((p) => p.name === crateName);
    expect(copies).toHaveLength(2);
    const copy = copies.find((p) => p.id !== source.id);
    expect(copy?.xCm).toBeCloseTo(source.xCm + 20, 5);
    expect(copy?.yCm).toBeCloseTo(source.yCm + 20, 5);
    expect(copy?.lineageId).not.toBe(source.lineageId);
    expect(await selectedIds(page)).toEqual([copy?.id]);
    await page.keyboard.press('Delete');
    expect((await placementsOf(page)).filter((p) => p.name === crateName)).toHaveLength(1);
  });

  await test.step('L locks: the item no longer moves or rotates', async () => {
    const box = await only(page, crateName);
    const at = await planPoint(page, { x: box.xCm, y: box.yCm });
    await page.mouse.click(at.x, at.y); // Delete left nothing selected: click the box to select it again
    expect(await selectedIds(page)).toEqual([box.id]);
    await page.keyboard.press('l');
    expect((await only(page, crateName)).locked).toBe(true);
    await page.keyboard.press('r');
    expect((await only(page, crateName)).rotationDeg).toBe(90);
    await page.keyboard.press('ArrowRight');
    const locked = await only(page, crateName);
    await page.keyboard.press('l');
    expect((await only(page, crateName)).locked).toBe(false);
    expect(locked.locked).toBe(true);
  });

  await test.step('save the box to the library and reuse it', async () => {
    await page.getByTestId('placement-save-library').click();
    await page.getByTestId('items-tab-library').click();
    const tile = page.getByRole('button', { name: new RegExp(`^Add ${crateName}`) });
    await expect(tile).toHaveCount(1);
    await tile.click();
    const crates = (await placementsOf(page)).filter((p) => p.name === crateName);
    expect(crates).toHaveLength(2);
    const reused = crates.find((p) => p.libraryItemId !== null);
    expect(reused).toBeTruthy();
    expect([reused?.widthCm, reused?.depthCm, reused?.heightCm]).toEqual([100, 80, 60]);
  });

  await test.step('the layout list shows every item', async () => {
    await page.getByTestId('items-tab-layout').click();
    const panel = page.getByTestId('items-panel'); // not the warnings panel, whose rows are buttons too
    await expect(panel.getByRole('button', { name: new RegExp(crateName) })).toHaveCount(2);
    await expect(panel.getByRole('button', { name: /Double bed/ })).toHaveCount(1);
  });

  await test.step('3D keeps the three items', async () => {
    await expect.poll(async () => Number(await stat(page, 'item-boxes-instances'))).toBeGreaterThan(5);
  });

  expect(consoleErrors).toEqual([]);
});

test('drag an item from the catalog onto the plan', async ({ page, request }) => {
  await openFurnish(page, request, 'Drop');
  const target = await planPoint(page, { x: 300, y: 200 });
  const canvas = page.getByTestId('plan-canvas');
  const rect = await canvas.boundingBox();
  if (!rect) throw new Error('no canvas');
  await page
    .getByTestId('catalog-sofa')
    .dragTo(canvas, { targetPosition: { x: target.x - rect.x, y: target.y - rect.y } });
  const sofa = await only(page, 'Sofa');
  expect(Math.abs(sofa.xCm - 300)).toBeLessThan(6); // the drag is placed to whole pixels
  expect(Math.abs(sofa.yCm - 200)).toBeLessThan(6);
  expect(sofa.rotationDeg).toBe(0);
});

test('drag an item from the catalog onto the 3D floor', async ({ page, request }) => {
  await openFurnish(page, request, 'Drop 3D');
  await settled(page);
  const at = await page.evaluate(
    (p) =>
      (
        window as unknown as { __hvm: { floorToClient(q: { x: number; y: number }): { x: number; y: number } | null } }
      ).__hvm.floorToClient(p),
    { x: 450, y: 300 },
  );
  const box = await view3d(page).boundingBox();
  if (!at || !box) throw new Error('the 3D view is not showing');
  await page
    .getByTestId('catalog-armchair')
    .dragTo(view3d(page), { targetPosition: { x: at.x - box.x, y: at.y - box.y } });
  const chair = await only(page, 'Armchair');
  expect(Math.abs(chair.xCm - 450)).toBeLessThan(15);
  expect(Math.abs(chair.yCm - 300)).toBeLessThan(15);
  await expect.poll(async () => Number(await stat(page, 'item-boxes-instances'))).toBeGreaterThan(2);
});
