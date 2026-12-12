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

// Needs the real split workspace and project loading from WP-10b; enable once it has merged.
test.fixme('split view: dragging a wall endpoint in 2D updates the 3D view', async () => {});
