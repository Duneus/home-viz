import type { Vec2 } from '@hvm/domain';
import {
  clickWorld,
  dragWorld,
  hoverWorld,
  hvmDoc,
  hvmState,
  openingCount,
  seedProject,
  shot,
  wallCount,
} from '../support/structure';
import { expect, test } from '../support/test';
import { settled, stat, view3d } from '../support/view3d';

// WebGL-dependent (the 3D round trips): one retry (A§9.6).
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const UNDO = 'ControlOrMeta+z';
const REDO = 'ControlOrMeta+Shift+z';

/** Plan coordinates are centimetres here (1 raster px = 1 cm). A 6 x 4 m room with a partition in the middle. */
const ROOM = { x0: 200, y0: 150, x1: 800, y1: 550 };

test('trace an apartment by hand: walls, partition, door, window, passage, undo, inspector, 3D round trips', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, { name: unique('Trace') });
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(async () => (await hvmState(page)).view.camera2D).not.toBeNull();
  await expect(view3d(page)).toBeVisible();

  // R-22: chain four walls; the last click on the first corner closes the room and ends the chain.
  await page.keyboard.press('w');
  expect((await hvmState(page)).tool).toBe('wall');
  for (const p of [
    { x: ROOM.x0, y: ROOM.y0 },
    { x: ROOM.x1, y: ROOM.y0 },
    { x: ROOM.x1, y: ROOM.y1 },
    { x: ROOM.x0, y: ROOM.y1 },
    { x: ROOM.x0, y: ROOM.y0 },
  ]) {
    await clickWorld(page, p);
  }
  await expect.poll(() => wallCount(page)).toBe(4);
  expect((await hvmState(page)).history.past).toHaveLength(4); // one undoable step per segment

  // A partition from the middle of the top wall to the middle of the bottom wall: both ends are T-attachments.
  await clickWorld(page, { x: 500, y: ROOM.y0 });
  await clickWorld(page, { x: 500, y: ROOM.y1 });
  await page.keyboard.press('Enter');
  await expect.poll(() => wallCount(page)).toBe(5);
  // clicks land on whole screen pixels, so x is within a pixel or two of 500; y is exact because both ends snapped
  const partition = Object.values((await hvmDoc(page)).walls).find((w) => Math.abs(w.a.x - 500) < 3 && w.a.x === w.b.x);
  expect(partition, 'the partition snapped onto both walls').toBeDefined();
  expect(partition?.a.y).toBeCloseTo(ROOM.y0, 0);
  expect(partition?.b.y).toBeCloseTo(ROOM.y1, 0);
  await shot(page, 'trace-1-walls');

  // R-24: a door on the partition, a window on the top wall, a passage (Shift) on the bottom wall.
  await page.keyboard.press('d');
  await clickWorld(page, { x: 500, y: 260 });
  await expect.poll(() => openingCount(page)).toBe(1);
  await page.keyboard.press('n');
  await clickWorld(page, { x: 330, y: ROOM.y0 });
  await expect.poll(() => openingCount(page)).toBe(2);
  await page.keyboard.press('d');
  await clickWorld(page, { x: 650, y: ROOM.y1 }, { modifiers: ['Shift'] });
  await expect.poll(() => openingCount(page)).toBe(3);
  const types = Object.values((await hvmDoc(page)).openings)
    .map((o) => o.type)
    .sort();
  expect(types).toEqual(['door', 'passage', 'window']);
  await page.keyboard.press('v');
  await shot(page, 'trace-2-openings');

  // Undo / redo (R-05): the passage goes and comes back.
  await page.keyboard.press(UNDO);
  await expect.poll(() => openingCount(page)).toBe(2);
  await page.keyboard.press(REDO);
  await expect.poll(() => openingCount(page)).toBe(3);

  // R-23, R-29: select the east wall and type its length in the inspector; the walls joined at its end follow.
  await clickWorld(page, { x: ROOM.x1, y: 350 });
  await expect(page.getByTestId('wall-inspector')).toBeVisible();
  const length = page.getByTestId('wall-length');
  await expect(length).toHaveValue(/^(399\.\d|400|400\.\d)$/);
  await length.fill('450');
  await length.press('Enter');
  await expect
    .poll(async () => {
      const east = Object.values((await hvmDoc(page)).walls).find(
        (w) => Math.abs(w.a.x - ROOM.x1) < 3 && Math.abs(w.a.y - ROOM.y0) < 3 && Math.abs(w.b.x - ROOM.x1) < 3,
      );
      return east && Math.round(Math.hypot(east.b.x - east.a.x, east.b.y - east.a.y));
    })
    .toBe(450);
  // an invalid entry is refused with a red outline and changes nothing
  await length.fill('abc');
  await length.press('Enter');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await length.press('Escape');

  // UI round trip (moved here from m4): dragging a wall endpoint in 2D moves the 3D walls.
  await settled(page);
  const before = await stat(page, 'wall-bounds');
  await dragWorld(page, { x: ROOM.x1, y: ROOM.y0 + 450 }, { x: ROOM.x1 + 120, y: ROOM.y0 + 450 });
  await expect.poll(() => stat(page, 'wall-bounds')).not.toBe(before);
  const maxX = (b: string | null) => Number(b?.split(',')[3]);
  expect(maxX(await stat(page, 'wall-bounds'))).toBeGreaterThan(maxX(before) + 1);
  await shot(page, 'trace-3-dragged');

  // UI round trip (moved here from m4): the floor toggle of the project settings changes the 3D floor.
  await page.keyboard.press('Escape'); // clears the selection; the inspector shows the project settings
  await expect(page.getByTestId('project-settings')).toBeVisible();
  await expect(view3d(page)).toHaveAttribute('data-floor', 'plan', { timeout: 20_000 });
  await page.getByTestId('floor-shows-plan').uncheck();
  await expect(view3d(page)).toHaveAttribute('data-floor', 'color');
  await page.getByTestId('floor-shows-plan').check();
  await expect(view3d(page)).toHaveAttribute('data-floor', 'plan');

  // R-13: recalibrating through the status bar scale shows the change first, then scales the traced walls (one undo step).
  const lengthOf = (walls: Record<string, { a: Vec2; b: Vec2 }>) =>
    Object.values(walls).reduce((sum, w) => sum + Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), 0);
  const lengthBefore = lengthOf((await hvmDoc(page)).walls);
  await page.getByTestId('status-scale-button').click();
  expect((await hvmState(page)).tool).toBe('calibrate');
  await clickWorld(page, { x: 0, y: 0 });
  await clickWorld(page, { x: 100, y: 0 }); // the seeded reference line (100 cm) is now 110 cm
  await expect(page.getByTestId('calibrate-dialog')).toContainText('Recalibrate');
  await page.getByTestId('calibrate-length').fill('110');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('recalibrate-percent')).toHaveText('Everything traced from the plan grows by 10.0 %');
  await page.getByTestId('recalibrate-confirm').click();
  await expect(page.getByTestId('recalibrate-dialog')).toBeHidden();
  await expect(page.getByText('Scale changed')).toBeVisible();
  const lengthAfter = lengthOf((await hvmDoc(page)).walls);
  expect(lengthAfter / lengthBefore).toBeCloseTo(1.1, 4);
  expect(await wallCount(page)).toBe(5);
  await expect(page.getByTestId('status-scale')).toContainText('1 px = 1.1 cm');

  // The work was saved and survives a reload.
  await expect(page.getByTestId('save-indicator')).toContainText('Saved', { timeout: 10_000 });
  const saved = await hvmDoc(page);
  await page.reload();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(() => wallCount(page)).toBe(Object.keys(saved.walls).length);
  await hoverWorld(page, { x: 0, y: 0 });
  await shot(page, 'trace-4-reloaded');
  expect(consoleErrors.filter((e) => !/WebGL|GPU/i.test(e))).toEqual([]);
});
