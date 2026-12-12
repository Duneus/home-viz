import type { ProjectDoc } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../support/test';
import { type Hvm, settled, stat, view3d } from '../support/view3d';

// Live sync and the failure overlay, without any WP-20 UI: the document is changed with `__hvm.mutateDoc` (A§7.13).
// Scene facts are read from the `data-*` attributes of the 3D view (wall bounds, floor mode, frames).
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1000, height: 700 } });

type HvmWindow = Window & { __hvm: Hvm };

test('a wall edited through the store reaches the 3D view in the same update', async ({ page, consoleErrors }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  const before = await stat(page, 'wall-bounds');
  expect(before).toMatch(/^-?[\d.]+(,-?[\d.]+){5}$/);

  // Move the east end of the longest wall 2 m further east: the model grows by 2 m.
  await page.evaluate(() => {
    const hvm = (window as unknown as HvmWindow).__hvm;
    hvm.mutateDoc('Move wall', (d) => {
      const walls = Object.values(d.walls);
      const east = walls.reduce((best, w) => (Math.max(w.a.x, w.b.x) > Math.max(best.a.x, best.b.x) ? w : best));
      const end = east.a.x > east.b.x ? east.a : east.b;
      end.x += 200;
    });
  });
  await expect.poll(() => stat(page, 'wall-bounds')).not.toBe(before);
  const maxX = (b: string | null) => Number(b?.split(',')[3]);
  expect(maxX(await stat(page, 'wall-bounds'))).toBeGreaterThan(maxX(before) + 1.5);
  expect(consoleErrors).toEqual([]);
});

test('the floor toggles between the plan texture and the solid colour', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment&plan=1');
  await expect(view3d(page)).toHaveAttribute('data-floor', 'plan', { timeout: 20_000 });
  const setFloor = (shows: boolean) =>
    page.evaluate((v) => {
      (window as unknown as HvmWindow).__hvm.mutateDoc('Toggle floor plan', (d) => {
        d.settings.floorShowsPlan = v;
      });
    }, shows);
  await setFloor(false);
  await expect(view3d(page)).toHaveAttribute('data-floor', 'color');
  await setFloor(true);
  await expect(view3d(page)).toHaveAttribute('data-floor', 'plan');
});

test('cutaway lowers every wall to 100 cm and the Cutaway button toggles it', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  const maxY = async () => Number((await stat(page, 'wall-bounds'))?.split(',')[4]);
  expect(await maxY()).toBeCloseTo(2.6, 2);
  await page.getByTestId('cutaway-toggle').click();
  await expect.poll(maxY).toBeCloseTo(1, 2);
  await expect(page.getByTestId('cutaway-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('cutaway-toggle').click();
  await expect.poll(maxY).toBeCloseTo(2.6, 2);
});

test('camera presets move the camera: Top looks straight down, Iso does not', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  const anchor = async () =>
    page.evaluate(() =>
      (
        window as unknown as { __hvm: { floorToClient(p: { x: number; y: number }): { x: number; y: number } | null } }
      ).__hvm.floorToClient({ x: 0, y: 0 }),
    );
  const iso = await anchor();
  await page.getByRole('button', { name: 'Top' }).click();
  await expect.poll(anchor).not.toEqual(iso);
  const top = await anchor();
  // seen from above with screen-up = -Z, the plan origin is the top-left corner of the model
  const far = await page.evaluate(() =>
    (
      window as unknown as { __hvm: { floorToClient(p: { x: number; y: number }): { x: number; y: number } | null } }
    ).__hvm.floorToClient({ x: 900, y: 600 }),
  );
  expect(top?.x).toBeLessThan(far?.x ?? 0);
  expect(top?.y).toBeLessThan(far?.y ?? 0);
});

test('losing the WebGL context shows "3D view unavailable"; Retry restores the scene', async ({ page }) => {
  await page.goto('/dev/3d?fixture=apartment');
  await settled(page);
  await page.evaluate(() => (window as unknown as HvmWindow).__hvm.loseContext());
  await expect(page.getByText('3D view unavailable')).toBeVisible();
  await page.getByTestId('view3d-retry').click();
  await expect(page.getByText('3D view unavailable')).toBeHidden();
  await settled(page);
  expect(Number(await stat(page, 'wall-triangles'))).toBeGreaterThan(200);
});

test('without a scale the 3D pane asks to set it first', async ({ page }) => {
  await page.goto('/dev/3d?fixture=empty&nocal=1');
  await expect(page.getByText('Set the scale first')).toBeVisible();
});

/** Creates a project through the API and seeds the apartment fixture walls with a scale (no WP-20 UI needed). */
async function seedApartment(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/projects', { data: { name } });
  expect(created.ok()).toBe(true);
  const bundle = (await created.json()) as { project: { id: string }; rev: number; doc: ProjectDoc };
  const apartment = fixtureDoc.apartment();
  const doc: ProjectDoc = {
    ...bundle.doc,
    calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 },
    walls: apartment.walls,
    openings: apartment.openings,
  };
  const saved = await request.put(`/api/projects/${bundle.project.id}/doc`, { data: { baseRev: bundle.rev, doc } });
  expect(saved.ok()).toBe(true);
  return bundle.project.id;
}

test('split view: the workspace shows 2D and 3D and a store edit reaches the 3D pane; the PNG carries the project name', async ({
  page,
  request,
  consoleErrors,
}) => {
  const name = `Sync flat ${Date.now().toString(36)}`;
  const id = await seedApartment(request, name);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto(`/p/${id}`);

  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(view3d(page)).toBeVisible();
  await settled(page);
  const before = await stat(page, 'wall-bounds');
  expect(Number(await stat(page, 'wall-triangles'))).toBeGreaterThan(200);
  if (process.env.HVM_SHOTS_DIR) await page.screenshot({ path: `${process.env.HVM_SHOTS_DIR}/m4-split.png` });

  await page.evaluate(() => {
    (window as unknown as HvmWindow).__hvm.mutateDoc('Move wall', (d) => {
      const walls = Object.values(d.walls);
      const east = walls.reduce((best, w) => (Math.max(w.a.x, w.b.x) > Math.max(best.a.x, best.b.x) ? w : best));
      (east.a.x > east.b.x ? east.a : east.b).x += 150;
    });
  });
  await expect.poll(() => stat(page, 'wall-bounds')).not.toBe(before);

  // Export from the header menu: R-66 name with the slugified project name.
  await page.getByTestId('export-menu').click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '3D view as PNG' }).click();
  expect((await download).suggestedFilename()).toMatch(/^sync-flat-[a-z0-9]+-layout-1-3d-\d{8}\.png$/);
  expect(consoleErrors).toEqual([]);
});

test('3D-only mode and the 2D-only mode mount and unmount the 3D view', async ({ page, request }) => {
  const id = await seedApartment(request, `Modes ${Date.now().toString(36)}`);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`/p/${id}`);
  await settled(page);
  await page.keyboard.press('1'); // 2D only
  await expect(view3d(page)).toHaveCount(0);
  await page.keyboard.press('3'); // 3D only
  await settled(page);
  await expect(page.getByTestId('plan-canvas')).toHaveCount(0);
  expect(Number(await stat(page, 'wall-triangles'))).toBeGreaterThan(200);
});
