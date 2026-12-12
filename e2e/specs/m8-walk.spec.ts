import path from 'node:path';
import { closestPointOnSegment, walkBlockingSegments, wallGeometryCached } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { Page } from '@playwright/test';
import { camera3D } from '../support/drag3d';
import { type FurnishHvm, planPoint, seedFurnishProject } from '../support/furnish';
import { expect, test } from '../support/test';
import { settled, stat } from '../support/view3d';

// WP-50 (M8): walk mode, smoke level. Enter with P, move, bump into walls, leave with Esc.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

const apartment = fixtureDoc.apartment();
const segments = walkBlockingSegments(wallGeometryCached(apartment.walls, apartment.openings));
const clearance = (p: { x: number; y: number }): number =>
  Math.min(
    ...segments.map((s) => {
      const c = closestPointOnSegment(s, p);
      return Math.hypot(p.x - c.x, p.y - c.y);
    }),
  );

/** Optional folder for the screenshots of the visual check (`HVM_SHOTS=/some/dir`). */
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.HVM_SHOTS) await page.screenshot({ path: path.join(process.env.HVM_SHOTS, `${name}.png`) });
};

/** The walker's plan position and heading (degrees), as published by the rig. */
async function walker(page: Page) {
  const text = await stat(page, 'walk-pos');
  const [x, y, yaw] = (text ?? '').split(',').map(Number);
  if (x === undefined || y === undefined || yaw === undefined || Number.isNaN(x))
    throw new Error(`no walk-pos: ${text}`);
  return { x, y, yaw };
}

const viewMode = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      (window as unknown as { __hvm: { getState(): { view: { viewMode: string } } } }).__hvm.getState().view.viewMode,
  );

test('walk mode: enter with P, walk, stay out of the walls, leave with Esc', async ({
  page,
  request,
  consoleErrors,
}) => {
  const id = await seedFurnishProject(request, `Walk ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean((window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc)))
    .toBe(true);
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  await settled(page);
  const cameraBefore = await camera3D(page);

  await test.step('P enters walk mode inside the apartment, at eye height, away from the walls', async () => {
    await page.keyboard.press('p');
    await expect(page.getByTestId('view3d')).toHaveAttribute('data-walk', 'on');
    await settled(page);
    const start = await walker(page);
    expect(start.x).toBeGreaterThan(20);
    expect(start.x).toBeLessThan(880);
    expect(start.y).toBeGreaterThan(20);
    expect(start.y).toBeLessThan(580);
    expect(clearance(start)).toBeGreaterThanOrEqual(25);
    await shot(page, 'walk-start');
  });

  await test.step('W moves the walker forward', async () => {
    const before = await walker(page);
    await page.keyboard.down('w');
    await expect
      .poll(async () => Math.hypot((await walker(page)).x - before.x, (await walker(page)).y - before.y))
      .toBeGreaterThan(30);
    await page.keyboard.up('w');
    await shot(page, 'walk-moved');
  });

  await test.step('every other key is captured while walking', async () => {
    await page.keyboard.press('1'); // would switch to 2D
    await page.keyboard.press('Delete');
    expect(await viewMode(page)).toBe('split');
  });

  await test.step('walking into walls never gets closer than 25 cm, in any direction', async () => {
    for (const key of ['w', 'a', 's', 'd']) {
      await page.keyboard.down('Shift');
      await page.keyboard.down(key);
      await page.waitForTimeout(1500);
      await page.keyboard.up(key);
      await page.keyboard.up('Shift');
      const at = await walker(page);
      expect(clearance(at), `after ${key}`).toBeGreaterThanOrEqual(24.9);
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(900);
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(600);
    }
  });

  await test.step('Esc leaves walk mode and gives the orbit camera back', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('view3d')).toHaveAttribute('data-walk', 'off');
    expect(await camera3D(page)).toEqual(cameraBefore);
    // the orbit camera works again: a drag on the canvas moves it
    const box = await page.getByTestId('view3d').boundingBox();
    if (!box) throw new Error('no 3D view');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y + 10, { steps: 6 });
    await page.mouse.up();
    expect(await camera3D(page)).not.toEqual(cameraBefore);
    await page.keyboard.press('1'); // keys work again
    expect(await viewMode(page)).toBe('2d');
    expect(consoleErrors).toEqual([]);
  });
});

test('walk mode from the 2D view opens the 3D view first, and ends when it goes away', async ({ page, request }) => {
  const id = await seedFurnishProject(request, `Walk2D ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  await page.keyboard.press('1');
  await expect(page.getByTestId('view3d')).toHaveCount(0);

  await page.keyboard.press('p');
  await expect(page.getByTestId('view3d')).toBeVisible();
  await expect(page.getByTestId('view3d')).toHaveAttribute('data-walk', 'on');
  expect(clearance(await walker(page))).toBeGreaterThanOrEqual(25);

  await page.getByRole('button', { name: '2D', exact: true }).click(); // the view switcher: the 3D view goes away
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(page.getByTestId('view3d')).toHaveAttribute('data-walk', 'off');
});
