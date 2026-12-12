import type { Page } from '@playwright/test';
import { placementsOf, seedFurnishProject } from '../support/furnish';
import { expect, test } from '../support/test';

// WP-42 (M9): keep several layouts, duplicate one, change the copy and compare the two side by side. The project is
// seeded through the REST API (calibrated, apartment walls, Furnish step); items go in through the real Items panel.
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

interface Hvm {
  worldToClient(view: 'plan' | 'compareA' | 'compareB', p: { x: number; y: number }): { x: number; y: number } | null;
  mutateDoc(label: string, recipe: (d: unknown) => void): void;
  getDoc(): { layouts: Record<string, { name: string }> };
  getState(): { view: { activeLayoutId: string | null } };
}
interface Win {
  __hvm: Hvm;
}
const hvm = (page: Page) => ({
  worldToClient: (view: 'plan' | 'compareA' | 'compareB', p: { x: number; y: number }) =>
    page.evaluate(([v, q]) => (window as unknown as Win).__hvm.worldToClient(v, q), [view, p] as const),
  activeLayout: () => page.evaluate(() => (window as unknown as Win).__hvm.getState().view.activeLayoutId as string),
  layoutNames: () =>
    page.evaluate(() =>
      Object.values((window as unknown as Win).__hvm.getDoc().layouts)
        .map((l) => l.name)
        .sort(),
    ),
});

const layoutMenu = (page: Page) => page.getByTestId('layout-switcher');
const chooseLayoutMenuItem = async (page: Page, name: string) => {
  await layoutMenu(page).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};

/** Colour of one canvas pixel under a client point, as [r, g, b]. */
const pixelAt = (page: Page, pane: 'a' | 'b', at: { x: number; y: number }) =>
  page.evaluate(
    ([p, q]) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        `[data-testid="compare-pane-${p}"] [data-testid="plan-canvas"]`,
      );
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) throw new Error('no canvas');
      const rect = canvas.getBoundingClientRect();
      const k = canvas.width / rect.width;
      return Array.from(
        ctx.getImageData(Math.round((q.x - rect.left) * k), Math.round((q.y - rect.top) * k), 1, 1).data.slice(0, 3),
      );
    },
    [pane, at] as const,
  );

/** True when the pixel is close to the given colour. */
const near = (px: number[], rgb: [number, number, number]) => px.every((v, i) => Math.abs(v - (rgb[i] ?? 0)) <= 40);
const RED: [number, number, number] = [0xd6, 0x40, 0x40];
const GREEN: [number, number, number] = [0x2a, 0x9d, 0x5c];
const AMBER: [number, number, number] = [0xe0, 0x9a, 0x1a];

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test('layouts: duplicate, change the copy, compare with diff markers and warning counts, delete and undo', async ({
  page,
  request,
  consoleErrors,
}) => {
  const id = await seedFurnishProject(request, `Compare ${Date.now().toString(36)}`);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('items-panel')).toBeVisible();
  await expect.poll(() => hvm(page).worldToClient('plan', { x: 0, y: 0 }).then(Boolean)).toBe(true);
  const first = await hvm(page).activeLayout();
  await expect(page.getByTestId('layout-name')).toHaveText('Layout 1');

  // Three items in layout 1, placed outside the apartment (clear of walls and doors) at known spots.
  await test.step('furnish Layout 1', async () => {
    for (const type of ['double-bed', 'sofa', 'dining-table']) await page.getByTestId(`catalog-${type}`).click();
    await expect.poll(async () => (await placementsOf(page)).length).toBe(3);
    await page.evaluate(() => {
      const spots: Record<string, [number, number]> = {
        'double-bed': [1000, 100],
        sofa: [1300, 100],
        'dining-table': [1000, 500],
      };
      (window as unknown as Win).__hvm.mutateDoc('Arrange', (d) => {
        const doc = d as {
          placements: Record<string, { catalogType: string; xCm: number; yCm: number; rotationDeg: number }>;
        };
        for (const p of Object.values(doc.placements)) {
          const spot = spots[p.catalogType];
          if (spot) [p.xCm, p.yCm] = spot;
          p.rotationDeg = 0;
        }
      });
    });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Fit to view' }).click();
    await expect.poll(() => hvm(page).worldToClient('plan', { x: 1300, y: 100 }).then(Boolean)).toBe(true);
  });

  await test.step('duplicate Layout 1: the copy is active and holds the same items', async () => {
    await chooseLayoutMenuItem(page, 'Duplicate layout');
    await expect(page.getByTestId('layout-name')).toHaveText('Layout 1 copy');
    expect(await hvm(page).layoutNames()).toEqual(['Layout 1', 'Layout 1 copy']);
    const all = await placementsOf(page);
    expect(all).toHaveLength(6);
    const copyId = await hvm(page).activeLayout();
    const copies = all.filter((p) => p.layoutId === copyId);
    const originals = all.filter((p) => p.layoutId === first);
    expect(copies.map((p) => p.lineageId).sort()).toEqual(originals.map((p) => p.lineageId).sort());
    expect(copies.map((p) => p.id).filter((i) => originals.some((o) => o.id === i))).toEqual([]);
  });

  const second = await hvm(page).activeLayout();
  const inCopy = async () => (await placementsOf(page)).filter((p) => p.layoutId === second);
  const byType = async (type: string) => {
    const found = (await inCopy()).filter((p) => p.catalogType === type);
    expect(found, `${type} in the copy`).toHaveLength(1);
    return found[0] as Awaited<ReturnType<typeof placementsOf>>[number];
  };

  await test.step('in the copy: move the sofa onto the bed, delete the table, add an armchair', async () => {
    const sofa = await byType('sofa');
    const from = await hvm(page).worldToClient('plan', { x: sofa.xCm, y: sofa.yCm });
    const to = await hvm(page).worldToClient('plan', { x: 1120, y: 100 });
    if (!from || !to) throw new Error('plan not mounted');
    await drag(page, from, to);
    await expect.poll(async () => (await byType('sofa')).xCm).toBeCloseTo(1120, 0);

    const table = await byType('dining-table');
    const at = await hvm(page).worldToClient('plan', { x: table.xCm, y: table.yCm });
    if (!at) throw new Error('plan not mounted');
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await inCopy()).length).toBe(2);

    await page.getByTestId('catalog-armchair').click();
    await expect.poll(async () => (await inCopy()).length).toBe(3);
    const chair = await byType('armchair');
    const chairAt = await hvm(page).worldToClient('plan', { x: chair.xCm, y: chair.yCm });
    const chairTo = await hvm(page).worldToClient('plan', { x: 1400, y: 500 });
    if (!chairAt || !chairTo) throw new Error('plan not mounted');
    await drag(page, chairAt, chairTo);
    await expect.poll(async () => (await byType('armchair')).xCm).toBeCloseTo(1400, 0);
    await page.keyboard.press('Escape');
  });

  await test.step('Compare opens both layouts side by side with counts and a change list', async () => {
    await chooseLayoutMenuItem(page, 'Compare layouts');
    await expect(page).toHaveURL(new RegExp(`\\?compare=${second},${first}|\\?compare=${first},${second}`));
    await expect(page.getByTestId('compare-view')).toBeVisible();
    await expect(page.getByTestId('layout-name')).toHaveText('Comparing');
    // The active layout (the copy) is A, the other one B.
    await expect(page.getByTestId('compare-name-a')).toHaveText('Layout 1 copy');
    await expect(page.getByTestId('compare-name-b')).toHaveText('Layout 1');

    await expect(page.getByTestId('compare-items-a')).toHaveText('3 items');
    await expect(page.getByTestId('compare-items-b')).toHaveText('3 items');
    await expect(page.getByTestId('compare-warnings-a')).toHaveText('1 warning'); // the sofa overlaps the bed
    await expect(page.getByTestId('compare-warnings-b')).toHaveText('0 warnings');

    await expect(page.getByTestId('compare-count-removed')).toHaveText('1'); // armchair, only in the copy (A)
    await expect(page.getByTestId('compare-count-added')).toHaveText('1'); // table, only in Layout 1 (B)
    await expect(page.getByTestId('compare-count-changed')).toHaveText('1'); // sofa
    await expect(page.getByTestId('compare-count-same')).toHaveText('1'); // bed
    const lines = await page.getByTestId('compare-change').allTextContents();
    expect(lines.map((t) => t.replace(/\s+/g, ' ').trim()).sort()).toEqual([
      'Armchair only in A',
      'Dining table only in B',
      'Sofa moved 180 cm',
    ]);
  });

  await test.step('diff colours: red only in A, green only in B, amber for the moved sofa (and its ghost)', async () => {
    const edge = async (view: 'compareA' | 'compareB', pane: 'a' | 'b', x: number, y: number, halfWidth: number) => {
      const at = await hvm(page).worldToClient(view, { x: x - halfWidth, y });
      if (!at) throw new Error('compare pane not mounted');
      return pixelAt(page, pane, at);
    };
    const chair = await byType('armchair');
    expect(near(await edge('compareA', 'a', chair.xCm, chair.yCm, chair.widthCm / 2), RED)).toBe(true);
    const table = (await placementsOf(page)).find((p) => p.layoutId === first && p.catalogType === 'dining-table');
    if (!table) throw new Error('table missing');
    expect(near(await edge('compareB', 'b', table.xCm, table.yCm, table.widthCm / 2), GREEN)).toBe(true);
    const sofaA = await byType('sofa');
    expect(near(await edge('compareA', 'a', sofaA.xCm, sofaA.yCm, sofaA.widthCm / 2), AMBER)).toBe(true);
    const sofaB = (await placementsOf(page)).find((p) => p.layoutId === first && p.catalogType === 'sofa');
    if (!sofaB) throw new Error('sofa missing');
    expect(near(await edge('compareB', 'b', sofaB.xCm, sofaB.yCm, sofaB.widthCm / 2), AMBER)).toBe(true);
    const bed = await byType('double-bed');
    expect(near(await edge('compareA', 'a', bed.xCm, bed.yCm, bed.widthCm / 2), AMBER)).toBe(false); // unchanged: no mark
  });

  await test.step('pan and zoom stay in sync between the panes', async () => {
    const probe = { x: 1000, y: 100 };
    const rel = async () => {
      const [a, b] = await Promise.all([
        hvm(page).worldToClient('compareA', probe),
        hvm(page).worldToClient('compareB', probe),
      ]);
      const [ra, rb] = await Promise.all(
        (['a', 'b'] as const).map((s) =>
          page.getByTestId(`compare-pane-${s}`).locator('[data-testid="plan-canvas"]').boundingBox(),
        ),
      );
      if (!a || !b || !ra || !rb) throw new Error('panes not mounted');
      return { a: { x: a.x - ra.x, y: a.y - ra.y }, b: { x: b.x - rb.x, y: b.y - rb.y } };
    };
    const before = await rel();
    expect(Math.abs(before.a.x - before.b.x)).toBeLessThan(1.5);

    await page.getByTestId('compare-pane-a').getByRole('button', { name: 'Zoom in' }).click();
    const zoomed = await rel();
    expect(Math.abs(zoomed.a.x - before.a.x)).toBeGreaterThan(5); // it did zoom
    expect(Math.abs(zoomed.a.x - zoomed.b.x)).toBeLessThan(1.5);
    expect(Math.abs(zoomed.a.y - zoomed.b.y)).toBeLessThan(1.5);

    const start = await hvm(page).worldToClient('compareB', { x: 1150, y: 300 });
    if (!start) throw new Error('pane B not mounted');
    await drag(page, start, { x: start.x - 70, y: start.y - 40 }); // dragging in pane B pans both
    const panned = await rel();
    expect(Math.abs(panned.a.x - zoomed.a.x + 70)).toBeLessThan(2);
    expect(Math.abs(panned.a.y - zoomed.a.y + 40)).toBeLessThan(2);
    expect(Math.abs(panned.a.x - panned.b.x)).toBeLessThan(1.5);
    expect((await placementsOf(page)).length).toBe(6); // read-only: dragging did not move an item
    await page.screenshot({ path: process.env.HVM_COMPARE_SHOT ?? '/dev/null' }).catch(() => undefined);
  });

  await test.step('choosing another layout in a pane selector swaps and keeps the URL in step', async () => {
    await page.getByTestId('compare-select-b').selectOption({ label: 'Layout 1 copy' });
    await expect(page.getByTestId('compare-name-a')).toHaveText('Layout 1');
    await expect(page.getByTestId('compare-name-b')).toHaveText('Layout 1 copy');
    await expect(page).toHaveURL(new RegExp(`\\?compare=${first},${second}`));
  });

  await test.step('Exit compare returns to the editor', async () => {
    await page.getByTestId('compare-exit').click();
    await expect(page.getByTestId('compare-view')).toHaveCount(0);
    await expect(page).not.toHaveURL(/compare/);
    await expect(page.getByTestId('plan-view')).toBeVisible();
  });

  await test.step('delete a layout and undo: placements come back and the layout is active again (R-05b)', async () => {
    await chooseLayoutMenuItem(page, 'Layout 1');
    expect(await hvm(page).activeLayout()).toBe(first);
    await chooseLayoutMenuItem(page, 'Layout 1 copy');
    await chooseLayoutMenuItem(page, 'Delete layout');
    await expect(page.getByText('Deleted layout "Layout 1 copy"')).toBeVisible();
    expect(await hvm(page).layoutNames()).toEqual(['Layout 1']);
    expect(await placementsOf(page)).toHaveLength(3);
    expect(await hvm(page).activeLayout()).toBe(first);

    await page.getByTestId('undo').click();
    expect(await hvm(page).layoutNames()).toEqual(['Layout 1', 'Layout 1 copy']);
    expect(await placementsOf(page)).toHaveLength(6);
    expect(await hvm(page).activeLayout()).toBe(second);
    await expect(page.getByTestId('layout-name')).toHaveText('Layout 1 copy');
  });

  await test.step('rename the layout', async () => {
    await chooseLayoutMenuItem(page, 'Rename layout…');
    await page.getByTestId('layout-rename-input').fill('Bedroom option');
    await page.getByTestId('layout-rename-save').click();
    await expect(page.getByTestId('layout-name')).toHaveText('Bedroom option');
  });

  expect(consoleErrors).toEqual([]);
});
