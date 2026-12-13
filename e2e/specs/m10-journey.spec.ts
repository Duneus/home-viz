import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { floorPoint, livePose, moveItemTo } from '../support/drag3d';
import { type FurnishHvm, placementsOf, planPoint, selectedIds } from '../support/furnish';
import {
  clientOf,
  fixturePath,
  pickPlan,
  readFixture,
  shot,
  snapshot,
  unique,
  waitForPlanReady,
  waitForSaved,
} from '../support/import';
import { clickWorld, hvmDoc, openingCount, setCamera, wallCount } from '../support/structure';
import { expect, test } from '../support/test';
import { pngSize, settled, stat, view3d } from '../support/view3d';

// M10 acceptance gate: the Must-only journey of plan §1.1 on one project, at the smallest supported window
// (1280 x 800): create, import a plan, calibrate, detect, fix by hand, furnish (catalog, box, GLB), arrange in 2D and
// 3D, warning, measure, layouts and compare, exports, reload. Everything goes through the real UI; the test hooks
// only read state and map world points to the screen.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1280, height: 800 } });

interface Truth {
  calibration: { p1: { x: number; y: number }; p2: { x: number; y: number }; lengthCm: number };
}
const truth = JSON.parse(fs.readFileSync(fixturePath('plan-apartment.json'), 'utf8')) as Truth;
/** cm per raster px of the generated plan; its top wall (1360 cm) is the calibration reference. */
const CM_PER_PX = truth.calibration.lengthCm / (truth.calibration.p2.x - truth.calibration.p1.x);
const TOP = { a: { x: 290 / CM_PER_PX, y: 330 / CM_PER_PX }, b: { x: 1650 / CM_PER_PX, y: 330 / CM_PER_PX } };

/** The bottom-left room of the east wing: x 826..1124, y 576..987 inside the walls (cm). */
const BED_AT = { x: 975, y: 790 };
const ARMCHAIR_AT = { x: 1060, y: 630 };
const PIANO_AT = { x: 1000, y: 450 };

type Item = Awaited<ReturnType<typeof placementsOf>>[number];

const only = async (page: Page, name: string): Promise<Item> => {
  const found = (await placementsOf(page)).filter((p) => p.name === name);
  expect(found, `placements named ${name}`).toHaveLength(1);
  return found[0] as Item;
};

/** Types a value into an inspector field and commits it. */
async function setField(page: Page, testId: string, value: number): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(String(value));
  await field.press('Enter');
}

/** Puts the selected item at a plan position through the inspector (a precise setup step, as a user would type it). */
async function placeSelectedAt(page: Page, at: { x: number; y: number }): Promise<void> {
  await setField(page, 'placement-x', at.x);
  await setField(page, 'placement-y', at.y);
}

async function drag2d(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const a = await planPoint(page, from);
  const b = await planPoint(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

const warningText = (page: Page) => page.getByTestId('status-warnings');

test('the Must-only journey: from an empty project to a furnished, compared and exported apartment, and back after a reload', async ({
  page,
  request,
  consoleErrors,
}) => {
  test.setTimeout(240_000);
  const name = unique('Journey');
  const downloads = test.info().outputPath('downloads');
  fs.mkdirSync(downloads, { recursive: true });

  // ---- 1. Create a project (Home -> New project) -------------------------------------------------------------
  await test.step('create a project', async () => {
    await page.goto('/');
    await page
      .getByTestId('new-project-card')
      .or(page.getByRole('button', { name: 'Start with an empty project' }))
      .click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog.getByLabel('Project name')).toBeFocused();
    await dialog.getByLabel('Project name').fill(name);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/p\/[^/?]+$/);
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('plan-empty-state')).toBeVisible();
    await expect(page.getByTestId('layout-name')).toHaveText('Layout 1');
    await shot(page, 'journey-01-empty-project');
  });
  const projectId = new URL(page.url()).pathname.split('/').pop() ?? '';

  // ---- 2. Import a plan, 3. calibrate ------------------------------------------------------------------------
  await test.step('import a plan image', async () => {
    await pickPlan(page, readFixture('plan-apartment.png', 'image/png'));
    await waitForPlanReady(page);
    await expect(page.getByTestId('plan-empty-state')).toBeHidden();
    expect((await snapshot(page)).tool).toBe('calibrate');
    await shot(page, 'journey-02-plan-imported');
  });

  await test.step('calibrate on the 1360 cm top wall', async () => {
    const c1 = await clientOf(page, TOP.a);
    const c2 = await clientOf(page, TOP.b);
    await page.mouse.click(c1.x, c1.y);
    await page.mouse.move(c2.x, c2.y);
    await page.mouse.click(c2.x, c2.y);
    await page.getByTestId('calibrate-length').fill('1360');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('status-scale')).toContainText(`1 px = ${CM_PER_PX.toFixed(2)} cm`);
    await expect(page.getByTestId('banner-no-walls')).toBeVisible();
    await shot(page, 'journey-03-calibrated');
  });

  // ---- 4. Detect walls, accept, confirm all suggestions -------------------------------------------------------
  await test.step('detect walls, accept the proposal, confirm every suggested opening', async () => {
    await page.getByRole('button', { name: 'Detect walls' }).first().click();
    await expect(page.getByTestId('detect-dialog')).toBeVisible();
    await page.getByTestId('detect-run').click();
    const review = page.getByTestId('proposal-review');
    await expect(review).toBeVisible({ timeout: 30_000 });
    await expect(review).toHaveAttribute('data-outcome', 'good');
    await shot(page, 'journey-04-proposal');
    await page.getByTestId('proposal-accept').click();
    await expect(review).toBeHidden();
    expect(await wallCount(page)).toBeGreaterThanOrEqual(10);
    await expect(page.getByTestId('suggestions-bar')).toBeVisible();
    await page.getByTestId('confirm-all-suggestions').click();
    await expect(page.getByTestId('suggestions-bar')).toBeHidden();
    const openings = Object.values((await hvmDoc(page)).openings);
    expect(openings.length).toBeGreaterThanOrEqual(5);
    expect(openings.every((o) => o.status === 'confirmed')).toBe(true);
    await settled(page);
    await shot(page, 'journey-05-detected');
  });

  // ---- 5. Fix a wall by hand, add a door ----------------------------------------------------------------------
  await test.step('draw a missing partition and shorten it from the inspector', async () => {
    const before = await wallCount(page);
    await page.keyboard.press('w');
    await clickWorld(page, { x: 1235, y: 330 });
    await clickWorld(page, { x: 1235, y: 570 });
    await page.keyboard.press('Enter');
    await expect.poll(() => wallCount(page)).toBe(before + 1);
    await page.keyboard.press('v');
    await clickWorld(page, { x: 1235, y: 450 });
    await expect(page.getByTestId('wall-inspector')).toBeVisible();
    const length = page.getByTestId('wall-length');
    await expect(length).toHaveValue(/^(23\d|240|24\d)/);
    await length.fill('200');
    await length.press('Enter');
    await expect
      .poll(async () => {
        const walls = Object.values((await hvmDoc(page)).walls).filter((w) => w.source === 'manual');
        const w = walls[0];
        return w ? Math.round(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)) : null;
      })
      .toBe(200);
    await page.keyboard.press('Escape');
  });

  await test.step('place a door on the partition between the west and the east rooms', async () => {
    const before = await openingCount(page);
    await page.keyboard.press('d');
    await clickWorld(page, { x: 820, y: 510 });
    await expect.poll(() => openingCount(page)).toBe(before + 1);
    await page.keyboard.press('v');
    await expect(page.getByTestId('opening-inspector')).toBeVisible();
    await expect(page.getByTestId('opening-type')).toHaveValue('door');
    await page.keyboard.press('Escape');
    await settled(page);
    await shot(page, 'journey-06-fixed');
  });

  // ---- 6. Furnish ---------------------------------------------------------------------------------------------
  await test.step('go to the Furnish step and rename the layout', async () => {
    await page.getByTestId('step-furnish').click();
    await expect(page.getByTestId('items-panel')).toBeVisible();
    await expect(page.getByTestId('banner-empty-layout')).toBeVisible();
    await page.getByTestId('layout-switcher').click();
    await page.getByRole('menuitem', { name: 'Rename layout…' }).click();
    await page.getByTestId('layout-rename-input').fill('Bedroom first');
    await page.getByTestId('layout-rename-input').press('Enter');
    await expect(page.getByTestId('layout-name')).toHaveText('Bedroom first');
    await setCamera(page, { cx: 1000 / CM_PER_PX, cy: 640 / CM_PER_PX, zoom: 1.1 });
  });

  await test.step('add a catalog double bed and give it its real size', async () => {
    await page.getByTestId('catalog-double-bed').click();
    const bed = await only(page, 'Double bed');
    expect(await selectedIds(page)).toEqual([bed.id]);
    await setField(page, 'placement-width', 140);
    await expect.poll(async () => (await only(page, 'Double bed')).widthCm).toBe(140);
    await placeSelectedAt(page, BED_AT);
    await expect.poll(async () => (await only(page, 'Double bed')).yCm).toBe(BED_AT.y);
  });

  await test.step('add a custom box "Piano"', async () => {
    await page.getByTestId('catalog-custom-box').click();
    await page.getByTestId('box-name').fill('Piano');
    for (const [id, value] of [
      ['box-width', '150'],
      ['box-depth', '60'],
      ['box-height', '120'],
    ] as const) {
      await page.getByTestId(id).fill(value);
      await page.getByTestId(id).press('Tab');
    }
    await page.getByTestId('box-add').click();
    const piano = await only(page, 'Piano');
    expect([piano.kind, piano.widthCm, piano.depthCm, piano.heightCm]).toEqual(['box', 150, 60, 120]);
    await placeSelectedAt(page, PIANO_AT);
  });

  await test.step('import a GLB model, size it and place it', async () => {
    await page.getByTestId('items-tab-library').click();
    await page.getByTestId('upload-glb').click();
    await expect(page.getByTestId('glb-import-dialog')).toBeVisible();
    await page.getByTestId('glb-file-input').setInputFiles(fixturePath('glb/y-up.glb'));
    await expect(page.getByTestId('glb-preview')).toBeVisible();
    await page.getByTestId('glb-name').fill('Armchair');
    await page.getByTestId('glb-lock').uncheck();
    for (const [id, value] of [
      ['glb-width', '80'],
      ['glb-depth', '85'],
      ['glb-height', '90'],
    ] as const) {
      await page.getByTestId(id).fill(value);
      await page.getByTestId(id).press('Enter');
    }
    await expect(page.getByTestId('glb-place')).toBeChecked();
    await page.getByTestId('glb-import').click();
    await expect(page.getByTestId('glb-import-dialog')).toHaveCount(0);
    const armchair = await only(page, 'Armchair');
    expect([armchair.kind, armchair.widthCm, armchair.depthCm, armchair.heightCm]).toEqual(['model', 80, 85, 90]);
    await placeSelectedAt(page, ARMCHAIR_AT);
    await page
      .getByTestId('items-tab-catalog')
      .click()
      .catch(() => undefined);
    await settled(page);
    await expect.poll(async () => Number(await stat(page, 'model-instances'))).toBeGreaterThan(0);
    await expect(warningText(page)).toHaveText('No warnings');
    await shot(page, 'journey-07-furnished');
  });

  // ---- 7. Arrange: move and rotate in 2D, drag in 3D -----------------------------------------------------------
  await test.step('drag the piano in 2D, then rotate it with R', async () => {
    const piano = await only(page, 'Piano');
    await drag2d(page, { x: piano.xCm, y: piano.yCm }, { x: piano.xCm + 80, y: piano.yCm - 10 });
    await expect.poll(async () => (await only(page, 'Piano')).xCm).toBeCloseTo(PIANO_AT.x + 80, -1);
    expect(await selectedIds(page)).toEqual([piano.id]);
    await page.keyboard.press('r');
    await expect.poll(async () => (await only(page, 'Piano')).rotationDeg).toBe(90);
    await shot(page, 'journey-08-arranged-2d');
  });

  await test.step('drag the bed on the floor of the 3D view; 2D follows', async () => {
    await page.getByTitle('Top view').click();
    await settled(page);
    const bed = await only(page, 'Double bed');
    const start = { x: bed.xCm, y: bed.yCm };
    const target = { x: start.x + 25, y: start.y + 20 };
    const from = await floorPoint(page, start);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await moveItemTo(page, bed.id, from, start, target, 3);
    expect(await livePose(page, bed.id)).not.toBeNull();
    await page.mouse.up();
    const moved = await only(page, 'Double bed');
    expect(Math.hypot(moved.xCm - start.x, moved.yCm - start.y)).toBeGreaterThan(15);
    await settled(page);
    await shot(page, 'journey-09-dragged-3d');
  });

  // ---- 8. Collision warning, resolved ----------------------------------------------------------------------------
  await test.step('a collision shows as a warning, and moving the item clears it', async () => {
    await page.keyboard.press('Escape');
    const armchair = await only(page, 'Armchair');
    const at = await planPoint(page, { x: armchair.xCm, y: armchair.yCm });
    await page.mouse.click(at.x, at.y);
    expect(await selectedIds(page)).toEqual([armchair.id]);
    const bed = await only(page, 'Double bed');
    await placeSelectedAt(page, { x: bed.xCm, y: bed.yCm });
    await expect(warningText(page)).toHaveText('1 warning');
    await expect(page.getByTestId('warning-row')).toContainText('overlaps');
    await shot(page, 'journey-10-collision');
    await placeSelectedAt(page, ARMCHAIR_AT);
    await expect(warningText(page)).toHaveText('No warnings');
    await page.keyboard.press('Escape');
  });

  // ---- 9. Measure ------------------------------------------------------------------------------------------------
  await test.step('measure a walkway between the bed and the armchair', async () => {
    await page.keyboard.press('m');
    const a = await planPoint(page, { x: 900, y: 700 });
    const b = await planPoint(page, { x: 900, y: 600 });
    await page.mouse.click(a.x, a.y);
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.click(b.x, b.y);
    const text = (await page.getByTestId('plan-hint').textContent()) ?? '';
    const cm = Number(/([\d.]+) cm/.exec(text)?.[1]);
    expect(Math.abs(cm - 100)).toBeLessThanOrEqual(4); // two clicks 100 cm apart, within the snap
    await shot(page, 'journey-11-measured');
    await page.keyboard.press('Escape');
    await page.keyboard.press('v');
  });

  // ---- 10. Duplicate the layout, change it, compare ---------------------------------------------------------------
  const first = await page.evaluate(
    () => (window as unknown as { __hvm: FurnishHvm }).__hvm.getState().view.activeLayoutId,
  );
  await test.step('duplicate the layout, change the copy', async () => {
    await page.getByTestId('layout-switcher').click();
    await page.getByRole('menuitem', { name: 'Duplicate layout' }).click();
    await expect(page.getByTestId('layout-name')).toHaveText('Bedroom first copy');
    const all = await placementsOf(page);
    expect(all).toHaveLength(6);
    const piano = all.find((p) => p.name === 'Piano' && p.layoutId !== first);
    if (!piano) throw new Error('the copy has no piano');
    const at = await planPoint(page, { x: piano.xCm, y: piano.yCm });
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await placementsOf(page)).length).toBe(5);
  });

  await test.step('compare the two layouts side by side', async () => {
    await page.getByTestId('layout-switcher').click();
    await page.getByRole('menuitem', { name: 'Compare layouts' }).click();
    await expect(page.getByTestId('compare-view')).toBeVisible();
    await expect(page.getByTestId('compare-items-a')).toHaveText('2 items');
    await expect(page.getByTestId('compare-items-b')).toHaveText('3 items');
    await expect(page.getByTestId('compare-count-added')).toHaveText('1'); // the piano, only in Layout "Bedroom first"
    await shot(page, 'journey-12-compare');
    await page.getByTestId('compare-exit').click();
    await expect(page.getByTestId('compare-view')).toHaveCount(0);
  });

  // ---- 11. Export ---------------------------------------------------------------------------------------------------
  await test.step('export the 2D plan as PNG', async () => {
    await page.getByTestId('export-menu').click();
    await page.getByRole('menuitem', { name: '2D plan as PNG' }).click();
    await expect(page.getByTestId('png2d-dialog')).toBeVisible();
    await shot(page, 'journey-13-export-2d');
    const download = page.waitForEvent('download');
    await page.getByTestId('png2d-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-2d-\d{8}\.png$/);
    const target = path.join(downloads, file.suggestedFilename());
    await file.saveAs(target);
    const size = pngSize(fs.readFileSync(target));
    expect(size.width).toBeGreaterThan(500);
    expect(size.height).toBeGreaterThan(400);
  });

  await test.step('export the 3D view as PNG', async () => {
    await settled(page);
    await page.getByTestId('export-menu').click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: '3D view as PNG' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-3d-\d{8}\.png$/);
    const target = path.join(downloads, file.suggestedFilename());
    await file.saveAs(target);
    expect(pngSize(fs.readFileSync(target)).width).toBeGreaterThan(500);
  });

  await test.step('export the item list as CSV', async () => {
    await page.getByTestId('export-menu').click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Item list as CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-items-\d{8}\.csv$/);
    const text = fs.readFileSync((await file.path()) as string, 'utf8').replace(/^﻿/, '');
    const rows = text.split('\r\n').filter(Boolean);
    expect(rows).toHaveLength(3); // header + the two items left in the copy
    expect(text).toContain('Double bed');
    expect(text).toContain('Armchair');
    expect(text).not.toContain('Piano');
  });

  // ---- 12. Reload: everything is still there -----------------------------------------------------------------------
  const walls = await wallCount(page);
  const openings = await openingCount(page);
  const placements = await placementsOf(page);
  await waitForSaved(page);
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await waitForPlanReady(page);
  await test.step('after a reload the project is the same', async () => {
    await expect.poll(() => wallCount(page)).toBe(walls);
    expect(await openingCount(page)).toBe(openings);
    const again = await placementsOf(page);
    expect(again.map((p) => [p.name, p.layoutId, p.xCm, p.yCm, p.rotationDeg]).sort()).toEqual(
      placements.map((p) => [p.name, p.layoutId, p.xCm, p.yCm, p.rotationDeg]).sort(),
    );
    await expect(page.getByTestId('status-scale')).toContainText(`1 px = ${CM_PER_PX.toFixed(2)} cm`);
    await expect(page.getByTestId('layout-name')).toHaveText('Bedroom first copy');
    await expect(page.getByTestId('step-furnish')).toHaveAttribute('aria-selected', 'true');
    await settled(page);
    await expect(view3d(page)).toBeVisible();
    await expect.poll(async () => Number(await stat(page, 'model-instances'))).toBeGreaterThan(0);
    const bundle = await (await request.get(`/api/projects/${projectId}`)).json();
    expect(bundle.project.name).toBe(name);
    expect(bundle.plan.originalName).toBe('plan-apartment.png');
    await shot(page, 'journey-14-reloaded');
  });

  expect(consoleErrors.filter((e) => !/WebGL|GPU/i.test(e))).toEqual([]);
  // `hvmDoc` is the last read of the run: nothing was left unsaved
  await waitForSaved(page);
  expect(Object.keys((await hvmDoc(page)).walls)).toHaveLength(walls);
});
