import { fixtureDoc } from '@hvm/domain/testing';
import type { Page } from '@playwright/test';
import { clickWorld, clientOf, dragWorld, hvmDoc, hvmState, seedProject, setCamera, shot } from '../support/structure';
import { expect, test } from '../support/test';
import { settled, stat, view3d } from '../support/view3d';

test.use({ viewport: { width: 1440, height: 860 } });

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const UNDO = 'ControlOrMeta+z';

async function open(page: Page, id: string, cam: { cx: number; cy: number; zoom: number }) {
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(async () => (await hvmState(page)).view.camera2D).not.toBeNull();
  await page.keyboard.press('1'); // 2D only: the whole canvas is the plan
  await setCamera(page, cam);
}

test('wall editing: endpoints stretch the neighbours, Esc cancels a drag, Alt detaches, undo restores', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, { name: unique('Edit walls'), plan: false, doc: fixtureDoc.lRoom() });
  await open(page, id, { cx: 200, cy: 150, zoom: 1.5 });

  await clickWorld(page, { x: 200, y: 0 });
  await expect(page.getByTestId('wall-inspector')).toBeVisible();

  // drag the east end of the top wall: the right wall (joined there) stretches with it
  await dragWorld(page, { x: 400, y: 0 }, { x: 460, y: -50 });
  let walls = (await hvmDoc(page)).walls;
  expect(walls.w1?.b.x).toBeCloseTo(460, 0);
  expect(walls.w1?.b.y).toBeCloseTo(-50, 0);
  expect(walls.w2?.a).toEqual(walls.w1?.b);
  expect((await hvmState(page)).history.past).toHaveLength(1);
  await shot(page, 'edit-1-stretched');

  // Esc during a drag throws the gesture away
  const from = await clientOf(page, { x: 460, y: -50 });
  const to = await clientOf(page, { x: 520, y: -100 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect((await hvmDoc(page)).walls.w1?.b.x).toBeCloseTo(460, 0);
  expect((await hvmState(page)).history.past).toHaveLength(1);

  // Alt+drag moves only this end and leaves the joint
  await dragWorld(page, { x: 460, y: -50 }, { x: 440, y: -90 }, { hold: 'Alt' });
  walls = (await hvmDoc(page)).walls;
  expect(walls.w1?.b.x).toBeCloseTo(440, 0);
  expect(walls.w2?.a.x).toBeCloseTo(460, 0);
  expect((await hvmState(page)).history.past).toHaveLength(2);

  await page.keyboard.press(UNDO);
  await page.keyboard.press(UNDO);
  walls = (await hvmDoc(page)).walls;
  expect(walls.w1?.b).toEqual({ x: 400, y: 0 });
  expect(walls.w2?.a).toEqual({ x: 400, y: 0 });
});

test('openings: slide along the wall, resize from an end handle, stop at the neighbour, delete, undo', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, {
    name: unique('Edit openings'),
    plan: false,
    doc: fixtureDoc.apartment(),
  });
  await open(page, id, { cx: 450, cy: 300, zoom: 1 });

  // door-hall: on the wall h1 (y = 250), centre 150, 90 wide
  await clickWorld(page, { x: 150, y: 250 });
  await expect(page.getByTestId('opening-inspector')).toBeVisible();
  await dragWorld(page, { x: 150, y: 250 }, { x: 210, y: 250 });
  let door = (await hvmDoc(page)).openings['door-hall'];
  expect(door?.offsetCm).toBeCloseTo(210, 0);
  expect(door?.widthCm).toBe(90);

  // the end handle (right end of the opening) resizes; the left end stays
  const left = (door?.offsetCm ?? 0) - 45;
  await dragWorld(page, { x: left + 90, y: 250 }, { x: left + 130, y: 250 });
  door = (await hvmDoc(page)).openings['door-hall'];
  expect(door?.widthCm).toBeCloseTo(130, 0);
  expect((door?.offsetCm ?? 0) - (door?.widthCm ?? 0) / 2).toBeCloseTo(left, 0);

  // far to the right the opening stops at the end of the clear span instead of shrinking
  await dragWorld(page, { x: left + 65, y: 250 }, { x: 1000, y: 250 });
  door = (await hvmDoc(page)).openings['door-hall'];
  expect(door?.widthCm).toBeCloseTo(130, 0);
  expect((door?.offsetCm ?? 0) + (door?.widthCm ?? 0) / 2).toBeLessThanOrEqual(295);

  await page.keyboard.press('Delete');
  expect((await hvmDoc(page)).openings['door-hall']).toBeUndefined();
  await page.keyboard.press(UNDO);
  expect((await hvmDoc(page)).openings['door-hall']).toBeDefined();
});

test('deleting several objects shows an undoable toast; a typed length that shortens a wall removes its openings with a toast (R-25)', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, { name: unique('Delete'), plan: false, doc: fixtureDoc.apartment() });
  await open(page, id, { cx: 450, cy: 300, zoom: 1 });

  // marquee over the top-left corner: the wall pieces and the windows in it
  const a = await clientOf(page, { x: -40, y: -40 });
  const b = await clientOf(page, { x: 320, y: 40 });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
  const selection = (await hvmState(page)).selection;
  expect(selection.kind).toBe('structure');
  const before = await hvmDoc(page);
  await page.keyboard.press('Delete');
  const toast = page.getByTestId('toasts').getByText(/^Deleted \d+ walls?/);
  await expect(toast).toBeVisible();
  await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
  expect(Object.keys((await hvmDoc(page)).walls).sort()).toEqual(Object.keys(before.walls).sort());
  expect(Object.keys((await hvmDoc(page)).openings).sort()).toEqual(Object.keys(before.openings).sort());

  // shorten the bottom wall through the inspector: the front door (centre 200, 100 wide) no longer fits
  await clickWorld(page, { x: 600, y: 600 });
  await expect(page.getByTestId('wall-inspector')).toBeVisible();
  await page.getByTestId('wall-length').fill('150');
  await page.getByTestId('wall-length').press('Enter');
  await expect(page.getByTestId('toasts').getByText(/no longer fit and were removed/)).toBeVisible();
  expect((await hvmDoc(page)).openings['door-front']).toBeUndefined();
  await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
  expect((await hvmDoc(page)).openings['door-front']).toBeDefined();
  await shot(page, 'edit-2-after-undo');
  // keep the 3D import used: the 2D-only mode has no 3D view
  await expect(view3d(page)).toHaveCount(0);
  void settled;
  void stat;
});
