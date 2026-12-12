import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { type FurnishHvm, placementsOf, planPoint, seedFurnishProject, selectedIds } from '../support/furnish';
import { expect, test } from '../support/test';
import { pngSize, settled, view3d } from '../support/view3d';

// WP-40 (M6): arrange with snapping and warnings, measure, export the plan and the item list. The project is seeded
// through the REST API (calibrated, apartment walls, Furnish step). In the apartment fixture the living room is the
// cell x 10..295, y 10..245 (cm), whose left wall has its inner face at x = 10 and no openings.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

interface DragMeta {
  gesture: {
    kind: string;
    meta: {
      snap: { snapped: { edge: string; target: { kind: string } }[] } | null;
      clearances: { side: string; distanceCm: number }[];
      warnings: { kind: string }[];
    };
  } | null;
  toolOverlay: {
    kind: string;
    a: { x: number; y: number } | null;
    b: { x: number; y: number } | null;
    snapped: boolean;
  } | null;
}
const state = (page: Page): Promise<DragMeta> =>
  page.evaluate(
    () => (window as unknown as { __hvm: { getState(): DragMeta } }).__hvm.getState() as unknown as DragMeta,
  );

/** Optional folder for the screenshots of the visual check (`HVM_SHOTS=/some/dir`). */
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.HVM_SHOTS) await page.screenshot({ path: path.join(process.env.HVM_SHOTS, `${name}.png`) });
};

const only = async (page: Page, name: string) => {
  const found = (await placementsOf(page)).filter((p) => p.name === name);
  expect(found, `placements named ${name}`).toHaveLength(1);
  return found[0] as Awaited<ReturnType<typeof placementsOf>>[number];
};

async function dropFromCatalog(page: Page, tile: string, at: { x: number; y: number }) {
  const target = await planPoint(page, at);
  const rect = await page.getByTestId('plan-canvas').boundingBox();
  if (!rect) throw new Error('no canvas');
  await page
    .getByTestId(tile)
    .dragTo(page.getByTestId('plan-canvas'), { targetPosition: { x: target.x - rect.x, y: target.y - rect.y } });
}

/** Reddish pixels in a picture: the tint of a warned item in 3D, the outline in 2D. */
async function reddish(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
      if (r > 150 && r - g > 55 && r - b > 55) count++;
    }
    return count;
  }, png.toString('base64'));
}

test('arrange: snap flush, collide, see the warning everywhere, measure, export the plan and the list', async ({
  page,
  request,
  consoleErrors,
}) => {
  const id = await seedFurnishProject(request, `Arrange ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean((window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc)))
    .toBe(true);
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  await settled(page);

  await dropFromCatalog(page, 'catalog-wardrobe', { x: 150, y: 100 });
  const dropped = await only(page, 'Wardrobe');
  await expect(page.getByTestId('status-warnings')).toHaveText('No warnings');

  await test.step('dragging the wardrobe towards the left wall snaps it flush, with a highlight and labels', async () => {
    const from = await planPoint(page, { x: dropped.xCm, y: dropped.yCm });
    const to = await planPoint(page, { x: 68, y: dropped.yCm }); // its left edge would end 8 cm from the face
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 6 });
    await page.mouse.move(to.x, to.y, { steps: 6 });

    const live = await state(page);
    expect(live.gesture?.kind).toBe('item-drag');
    expect(live.gesture?.meta.snap?.snapped.map((s) => [s.edge, s.target.kind])).toEqual([['left', 'wall']]);
    // R-51: the distances to the walls on the other sides
    expect(live.gesture?.meta.clearances.map((c) => c.side)).toContain('right');
    await shot(page, 'drag-snap');

    await page.mouse.up();
    const wardrobe = await only(page, 'Wardrobe');
    expect(wardrobe.xCm).toBeCloseTo(60, 1); // 10 (wall face) + 100 / 2
    expect(wardrobe.rotationDeg).toBe(0);
    expect(Math.abs(wardrobe.yCm - dropped.yCm)).toBeLessThan(0.5);
  });

  await test.step('Alt turns snapping off', async () => {
    const wardrobe = await only(page, 'Wardrobe');
    const from = await planPoint(page, { x: wardrobe.xCm, y: wardrobe.yCm });
    const to = await planPoint(page, { x: wardrobe.xCm + 20, y: wardrobe.yCm });
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    expect((await state(page)).gesture?.meta.snap).toBeNull();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    expect((await only(page, 'Wardrobe')).xCm).toBeCloseTo(wardrobe.xCm + 20, 0);
    await page.keyboard.press('ControlOrMeta+z');
    expect((await only(page, 'Wardrobe')).xCm).toBeCloseTo(60, 1);
  });

  const quiet3d = await view3d(page).screenshot();
  const redBefore = await reddish(page, quiet3d);

  await test.step('a chest of drawers dropped onto the wardrobe is warned, never blocked', async () => {
    await dropFromCatalog(page, 'catalog-chest-of-drawers', { x: 150, y: 45 });
    const chest = await only(page, 'Chest of drawers');
    const from = await planPoint(page, { x: chest.xCm, y: chest.yCm });
    const to = await planPoint(page, { x: 60, y: 55 });
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    // the warning shows live, in the status bar, before the mouse is released
    await expect(page.getByTestId('status-warnings')).toHaveText('1 warning');
    await shot(page, 'drag-collision');
    await page.mouse.up();
    await page.keyboard.up('Alt');
  });

  await test.step('the warning shows in the status bar, the panel, 2D and 3D', async () => {
    await expect(page.getByTestId('status-warnings')).toHaveText('1 warning');
    await expect(page.getByTestId('warnings-count')).toHaveText('1');
    const row = page.getByTestId('warning-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('overlaps');
    await expect(row).toContainText('Wardrobe');
    await expect(row).toContainText('Chest of drawers');

    // 2D: the red outline of the glyph. Look at the plan canvas around the wardrobe.
    const plan = await page.getByTestId('plan-canvas').screenshot();
    expect(await reddish(page, plan)).toBeGreaterThan(40);

    // 3D: the red tint
    await settled(page);
    await expect.poll(async () => reddish(page, await view3d(page).screenshot())).toBeGreaterThan(redBefore + 200);
    await shot(page, 'warnings');

    // a click on the warning selects the item
    await page.mouse.click(5, 5);
    await row.click();
    expect(await selectedIds(page)).toHaveLength(1);
  });

  await test.step('measure from the wardrobe to the wall, snapped to both', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');
    const bottom = (await only(page, 'Wardrobe')).yCm + 30; // the wardrobe is 60 cm deep
    const a = await planPoint(page, { x: 60, y: bottom - 3 }); // 3 cm above its bottom edge
    const b = await planPoint(page, { x: 60, y: 248 }); // 3 cm inside the wall below (its face is y = 245)
    await page.mouse.move(a.x, a.y);
    await page.mouse.click(a.x, a.y);
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.click(b.x, b.y);
    const overlay = (await state(page)).toolOverlay;
    expect(overlay?.snapped).toBe(true);
    expect(overlay?.a?.x).toBeCloseTo(60, 1);
    expect(overlay?.a?.y).toBeCloseTo(bottom, 1);
    expect(overlay?.b?.y).toBeCloseTo(245, 1);
    await expect(page.getByTestId('plan-hint')).toContainText(`${(245 - bottom).toFixed(1)} cm`);
    await shot(page, 'measure');
    await page.keyboard.press('Escape');
    expect((await state(page)).toolOverlay).toBeNull();
    await page.keyboard.press('v');
  });

  await test.step('export the plan as a PNG with the options dialog', async () => {
    await page.getByTestId('export-menu').click();
    await page.getByRole('menuitem', { name: '2D plan as PNG' }).click();
    const dialog = page.getByTestId('png2d-dialog');
    await expect(dialog).toBeVisible();
    await page.getByTestId('png2d-scale-1').check();
    const sizeText = (await page.getByTestId('png2d-size').textContent()) ?? '';
    const [, w, h] = /(\d+) × (\d+) px/.exec(sizeText) ?? [];
    const download = page.waitForEvent('download');
    await page.getByTestId('png2d-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^arrange-[a-z0-9]+-layout-1-2d-\d{8}\.png$/);
    const png = await readFile(await file.path());
    expect(pngSize(png)).toEqual({ width: Number(w), height: Number(h) });
    // the apartment is 9 x 6 m at 1 px per cm, plus margins and the legend column
    expect(pngSize(png).width).toBeGreaterThan(950);
    expect(pngSize(png).height).toBeGreaterThan(650);
    // white background, dark walls and text, and the red outline of the warned items
    expect(await reddish(page, png)).toBeGreaterThan(20);
    if (process.env.HVM_SHOTS) await writeFile(path.join(process.env.HVM_SHOTS, 'export-2d.png'), png);
  });

  await test.step('export the item list as CSV and check its content', async () => {
    await page.getByTestId('export-menu').click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Item list as CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^arrange-[a-z0-9]+-layout-1-items-\d{8}\.csv$/);
    const bytes = await readFile(await file.path());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = bytes.toString('utf8').replace(/^﻿/, '').split('\r\n');
    expect(lines[0]).toBe(
      'layout,#,name,type,source,width_cm,depth_cm,height_cm,elevation_cm,x_cm,y_cm,rotation_deg,color,warnings,notes',
    );
    const wardrobe = await only(page, 'Wardrobe');
    const chest = await only(page, 'Chest of drawers');
    const rows = lines.slice(1, 3).map((l) => l.split(','));
    expect(lines[3]).toBe('');
    const byName = Object.fromEntries(rows.map((r) => [r[2], r]));
    expect(byName.Wardrobe?.slice(0, 2)).toEqual(['Layout 1', byName.Wardrobe?.[1]]);
    expect(byName.Wardrobe?.slice(3, 9)).toEqual(['wardrobe', 'catalog', '100', '60', '200', '0']);
    expect(Number(byName.Wardrobe?.[9])).toBeCloseTo(wardrobe.xCm, 2);
    expect(Number(byName.Wardrobe?.[10])).toBeCloseTo(wardrobe.yCm, 2);
    expect(byName.Wardrobe?.[11]).toBe('0');
    expect(byName['Chest of drawers']?.slice(3, 9)).toEqual(['chest-of-drawers', 'catalog', '80', '45', '90', '0']);
    expect(Number(byName['Chest of drawers']?.[9])).toBeCloseTo(chest.xCm, 2);
    // the numbers are the legend's, and the warnings column names the other item by its number
    const numberOf = (name: string) => byName[name]?.[1];
    expect(byName.Wardrobe?.[13]).toBe(`overlaps #${numberOf('Chest of drawers')} Chest of drawers`);
    expect(byName['Chest of drawers']?.[13]).toBe(`overlaps #${numberOf('Wardrobe')} Wardrobe`);
  });

  await test.step('pulling the chest away clears the warning everywhere', async () => {
    const chest = await only(page, 'Chest of drawers');
    const at = await planPoint(page, { x: chest.xCm, y: chest.yCm });
    await page.mouse.click(at.x, at.y); // the chest is on top of the wardrobe
    expect(await selectedIds(page)).toEqual([chest.id]);
    await page.getByTestId('placement-x').fill(String(chest.xCm + 100));
    await page.getByTestId('placement-x').press('Enter');
    await expect(page.getByTestId('status-warnings')).toHaveText('No warnings');
    await expect(page.getByTestId('warning-row')).toHaveCount(0);
  });

  expect(consoleErrors).toEqual([]);
});
