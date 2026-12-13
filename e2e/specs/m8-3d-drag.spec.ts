import path from 'node:path';
import type { Page } from '@playwright/test';
import { camera3D, floorPoint, livePose, moveItemTo } from '../support/drag3d';
import { type FurnishHvm, placementsOf, planPoint, seedFurnishProject, selectedIds } from '../support/furnish';
import { expect, test } from '../support/test';
import { settled } from '../support/view3d';

// WP-50 (M8): pick and drag items on the floor of the 3D view. The apartment fixture's living room is the cell
// x 10..295, y 10..245 (cm); its left wall has its inner face at x = 10 and no openings.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

/** Optional folder for the screenshots of the visual check (`HVM_SHOTS=/some/dir`). */
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.HVM_SHOTS) await page.screenshot({ path: path.join(process.env.HVM_SHOTS, `${name}.png`) });
};

interface Live {
  gesture: {
    kind: string;
    meta: { sourceView: string; snap: { snapped: { edge: string; target: { kind: string } }[] } | null };
  } | null;
  history: { past: unknown[] };
}
const live = (page: Page): Promise<Live> =>
  page.evaluate(() => (window as unknown as { __hvm: { getState(): Live } }).__hvm.getState() as unknown as Live);

const only = async (page: Page, name: string) => {
  const found = (await placementsOf(page)).filter((p) => p.name === name);
  expect(found, `placements named ${name}`).toHaveLength(1);
  return found[0] as Awaited<ReturnType<typeof placementsOf>>[number];
};

/** Adds an item from the catalog (the Add button of its tile) and parks it at a known place, as one setup step. */
async function addAt(page: Page, tile: string, name: string, at: { x: number; y: number }, rotationDeg = 0) {
  await page.getByTestId(tile).click();
  const item = await only(page, name);
  await page.evaluate(
    ([id, x, y, r]) =>
      (
        window as unknown as {
          __hvm: {
            mutateDoc(label: string, f: (d: { placements: Record<string, Record<string, number>> }) => void): void;
          };
        }
      ).__hvm.mutateDoc('Place', (d) => {
        const p = d.placements[id as string];
        if (p) Object.assign(p, { xCm: x, yCm: y, rotationDeg: r });
      }),
    [item.id, at.x, at.y, rotationDeg] as const,
  );
  return item.id;
}

/** A small region of the plan canvas as bytes: it changes when something is drawn there. */
async function planRegion(page: Page, at: { x: number; y: number }): Promise<string> {
  const box = await page.getByTestId('plan-canvas').boundingBox();
  if (!box) throw new Error('no plan canvas');
  const p = await planPoint(page, at);
  const png = await page.screenshot({
    clip: { x: Math.max(box.x, p.x - 14), y: Math.max(box.y, p.y - 14), width: 28, height: 28 },
  });
  return png.toString('base64');
}

async function open(page: Page, request: Parameters<typeof seedFurnishProject>[0], name: string) {
  const id = await seedFurnishProject(request, `${name} ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean((window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc)))
    .toBe(true);
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  await settled(page);
  // The isometric view hides most of the floor behind the near walls (and picking never goes through a wall); the
  // top view shows it all.
  await page.getByTitle('Top view').click();
  await settled(page);
}

test('drag an item in 3D: it follows in 2D, snaps to the wall, undo puts it back', async ({
  page,
  request,
  consoleErrors,
}) => {
  await open(page, request, 'Drag3D');
  const id = await addAt(page, 'catalog-wardrobe', 'Wardrobe', { x: 150, y: 100 });
  await settled(page);

  await test.step('a click on the item selects it, a click on empty floor clears the selection', async () => {
    const onItem = await floorPoint(page, { x: 150, y: 100 });
    await page.mouse.click(onItem.x, onItem.y);
    expect(await selectedIds(page)).toEqual([id]);
    await expect(page.getByTestId('placement-inspector')).toBeVisible();

    const empty = await floorPoint(page, { x: 700, y: 500 });
    await page.mouse.click(empty.x, empty.y);
    expect(await selectedIds(page)).toEqual([]);
  });

  const cameraBefore = await camera3D(page);
  const stepsBefore = (await live(page)).history.past.length;
  const startRegion = await planRegion(page, { x: 30, y: 100 });

  await test.step('dragging moves it on the floor; 2D shows it moving, with the same snapping', async () => {
    const from = await floorPoint(page, { x: 150, y: 100 });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    // first leg: free floor, 8 cm short of the wall's snap range is not needed, the snap takes over near x = 60
    const mid = await moveItemTo(page, id, from, { x: 150, y: 100 }, { x: 110, y: 100 });
    expect(await livePose(page, id)).toMatchObject({ y: expect.closeTo(100, 0) });
    const midLive = await live(page);
    expect(midLive.gesture?.kind).toBe('item-drag');
    expect(midLive.gesture?.meta.sourceView).toBe('3d');
    expect(midLive.gesture?.meta.snap).toBeNull();

    // second leg: the left edge would end 8 cm from the wall face (x = 10): within the snap tolerance
    await moveItemTo(page, id, mid, { x: 110, y: 100 }, { x: 68, y: 100 }, 4);
    const snapped = await live(page);
    expect(snapped.gesture?.meta.snap?.snapped.map((s) => [s.edge, s.target.kind])).toEqual([['left', 'wall']]);
    expect((await livePose(page, id))?.x).toBeCloseTo(60, 1);

    // 2D draws the item at its new place (its glyph covers the region that was floor before)
    expect(await planRegion(page, { x: 30, y: 100 })).not.toBe(startRegion);
    await shot(page, '3d-drag-in-progress');

    await page.mouse.up();
    const wardrobe = await only(page, 'Wardrobe');
    expect(wardrobe.xCm).toBeCloseTo(60, 1);
    expect(wardrobe.rotationDeg).toBe(0);
    expect((await live(page)).gesture).toBeNull();
    expect((await live(page)).history.past.length).toBe(stepsBefore + 1);
  });

  await test.step('the drag did not orbit the camera', async () => {
    expect(await camera3D(page)).toEqual(cameraBefore);
  });

  await test.step('undo puts the item back in one step', async () => {
    await page.keyboard.press('ControlOrMeta+z');
    const wardrobe = await only(page, 'Wardrobe');
    expect([wardrobe.xCm, wardrobe.yCm]).toEqual([150, 100]);
    // the wardrobe is still selected, and a selected item shows its wall distances: look at the plain plan again
    await page.keyboard.press('Escape');
    expect(await planRegion(page, { x: 30, y: 100 })).toBe(startRegion);
    expect(consoleErrors).toEqual([]);
  });

  await test.step('orbit still works on empty space', async () => {
    const a = await floorPoint(page, { x: 700, y: 500 });
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 120, a.y + 20, { steps: 8 });
    await page.mouse.up();
    expect(await camera3D(page)).not.toEqual(cameraBefore);
  });
});

test('R turns the item during a 3D drag, Esc cancels, Alt turns snapping off, a locked item stays', async ({
  page,
  request,
}) => {
  await open(page, request, 'Drag3D keys');
  const id = await addAt(page, 'catalog-wardrobe', 'Wardrobe', { x: 150, y: 100 });
  await settled(page);
  const from = await floorPoint(page, { x: 150, y: 100 });

  await test.step('R during the drag turns it a quarter, committed with the move as one step', async () => {
    const steps = (await live(page)).history.past.length;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await moveItemTo(page, id, from, { x: 150, y: 100 }, { x: 200, y: 150 });
    await page.keyboard.press('r');
    await expect.poll(async () => (await livePose(page, id))?.rotationDeg).toBe(90);
    await page.mouse.up();
    const wardrobe = await only(page, 'Wardrobe');
    expect(wardrobe.rotationDeg).toBe(90);
    expect((await live(page)).history.past.length).toBe(steps + 1);
  });

  await test.step('Esc cancels the drag: nothing moves, no step', async () => {
    const before = await only(page, 'Wardrobe');
    const steps = (await live(page)).history.past.length;
    const at = await floorPoint(page, { x: before.xCm, y: before.yCm });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 80, at.y + 30, { steps: 6 });
    expect((await live(page)).gesture?.kind).toBe('item-drag');
    await page.keyboard.press('Escape');
    expect((await live(page)).gesture).toBeNull();
    await page.mouse.move(at.x + 120, at.y + 30, { steps: 3 });
    await page.mouse.up();
    const after = await only(page, 'Wardrobe');
    expect([after.xCm, after.yCm]).toEqual([before.xCm, before.yCm]);
    expect((await live(page)).history.past.length).toBe(steps);
  });

  await test.step('Alt turns snapping off in 3D too', async () => {
    const before = await only(page, 'Wardrobe');
    const at = await floorPoint(page, { x: before.xCm, y: before.yCm });
    await page.keyboard.down('Alt');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await moveItemTo(page, id, at, { x: before.xCm, y: before.yCm }, { x: 40, y: before.yCm }, 4);
    expect((await live(page)).gesture?.meta.snap).toBeNull();
    await page.mouse.up();
    await page.keyboard.up('Alt');
  });

  await test.step('a locked item selects but does not move, and says so', async () => {
    await page.keyboard.press('Escape');
    const wardrobe = await only(page, 'Wardrobe');
    const at = await floorPoint(page, { x: wardrobe.xCm, y: wardrobe.yCm });
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('l');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y + 20, { steps: 6 });
    await page.mouse.up();
    const after = await only(page, 'Wardrobe');
    expect([after.xCm, after.yCm]).toEqual([wardrobe.xCm, wardrobe.yCm]);
    await expect(page.getByText('This item is locked')).toBeVisible();
  });
});
