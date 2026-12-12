import fs from 'node:fs';
import type { Page } from '@playwright/test';
import {
  clientOf,
  createProject,
  dropOnPlan,
  fixturePath,
  openProject,
  readFixture,
  shot,
  unique,
  waitForPlanReady,
  waitForSaved,
} from '../support/import';
import { expect, test } from '../support/test';
import { settled, stat } from '../support/view3d';

// R-15..R-21 end to end on a synthetic clean plan (`pnpm synth:dump --variant clean-filled --seed 4`, see
// e2e/fixtures/files/plan-apartment.json for the ground truth): import, calibrate on the top wall, detect, review,
// accept, confirm all suggestions, then walls and openings are in 2D and 3D.
test.use({ viewport: { width: 1440, height: 860 } });
test.describe.configure({ retries: 1 });

const truth = JSON.parse(fs.readFileSync(fixturePath('plan-apartment.json'), 'utf8')) as {
  calibration: { p1: { x: number; y: number }; p2: { x: number; y: number }; lengthCm: number };
  walls: { a: { x: number; y: number }; b: { x: number; y: number } }[];
  openings: unknown[];
};
/** cm per raster px of the generated plan. */
const CM_PER_PX = truth.calibration.lengthCm / Math.hypot(...[truth.calibration.p2.x - truth.calibration.p1.x, 0]);
/** The 1360 cm top wall's centre-line, in raster px. */
const TOP = { a: { x: 290 / CM_PER_PX, y: 330 / CM_PER_PX }, b: { x: 1650 / CM_PER_PX, y: 330 / CM_PER_PX } };

interface State {
  proposal: { result: { outcome: string; walls: unknown[]; openings: unknown[] } } | null;
  detectionUi: { status: string; dialogOpen: boolean };
  doc: { walls: Record<string, { source: string }>; openings: Record<string, { status: string; type: string }> };
  history: { past: { label: string }[] };
  view: { viewMode: string };
  toasts: { text: string }[];
}
const state = (page: Page): Promise<State> =>
  page.evaluate((): State => {
    // biome-ignore lint/suspicious/noExplicitAny: the page's test hook
    const s = (window as any).__hvm.getState();
    return {
      proposal: s.proposal && {
        result: {
          outcome: s.proposal.result.outcome,
          walls: s.proposal.result.walls,
          openings: s.proposal.result.openings,
        },
      },
      detectionUi: { status: s.detectionUi.status, dialogOpen: s.detectionUi.dialogOpen },
      doc: { walls: s.doc.walls, openings: s.doc.openings },
      history: { past: s.history.past.map((h: { label: string }) => ({ label: h.label })) },
      view: { viewMode: s.view.viewMode },
      toasts: s.toasts.map((t: { text: string }) => ({ text: t.text })),
    };
  });

async function importAndCalibrate(page: Page, request: Parameters<typeof createProject>[0]) {
  const id = await createProject(request, unique('Detect'));
  await openProject(page, id);
  await dropOnPlan(page, readFixture('plan-apartment.png', 'image/png'));
  await waitForPlanReady(page);
  const c1 = await clientOf(page, TOP.a);
  const c2 = await clientOf(page, TOP.b);
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.move(c2.x, c2.y);
  await page.mouse.click(c2.x, c2.y);
  await page.getByTestId('calibrate-length').fill('1360');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('banner-set-scale')).toBeHidden();
  return id;
}

test('detect: calibrate, run with progress, review the proposal, accept, confirm all, see it in 2D and 3D', async ({
  page,
  request,
  consoleErrors,
}) => {
  await importAndCalibrate(page, request);
  await expect(page.getByTestId('banner-no-walls')).toBeVisible();
  await shot(page, 'detect-1-calibrated');

  await page.getByRole('button', { name: 'Detect walls' }).first().click();
  const dialog = page.getByTestId('detect-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('detect-region-summary')).toContainText('whole plan');
  await shot(page, 'detect-2-dialog');
  // a main-thread task over 50 ms during the run would freeze the UI (R-15); the 3D scene's own start-up is not ours
  await settled(page);
  await page.evaluate(() => {
    const w = window as unknown as { __longTasks: number[] };
    w.__longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longTasks.push(e.duration);
    }).observe({ entryTypes: ['longtask'] });
  });

  await page.getByTestId('detect-run').click();
  await expect(page.getByTestId('detect-progress')).toBeVisible();
  await shot(page, 'detect-3-progress');

  // R-17: the proposal is reviewed on the plan before anything is written
  const review = page.getByTestId('proposal-review');
  await expect(review).toBeVisible({ timeout: 30_000 });
  await expect(review).toHaveAttribute('data-outcome', 'good');
  await expect(page.getByTestId('detect-dialog')).toBeHidden();
  let s = await state(page);
  expect(s.history.past).toHaveLength(1); // only the calibration
  expect(Object.keys(s.doc.walls)).toHaveLength(0);
  expect(s.proposal?.result.walls.length).toBeGreaterThanOrEqual(10);
  expect(s.proposal?.result.openings.length).toBeGreaterThanOrEqual(5);
  const longTasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
  expect(longTasks.filter((d) => d > 50)).toEqual([]);
  await shot(page, 'detect-4-review');

  // Discard, then run again and accept
  await page.getByTestId('proposal-discard').click();
  await expect(review).toBeHidden();
  expect((await state(page)).proposal).toBeNull();
  await page.getByRole('button', { name: 'Detect walls' }).first().click();
  await page.getByTestId('detect-run').click();
  await expect(review).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('proposal-accept').click();
  await expect(review).toBeHidden();
  s = await state(page);
  expect(s.history.past.map((h) => h.label)).toEqual(['Set scale', 'Accept detection']);
  const walls = Object.values(s.doc.walls);
  expect(walls.length).toBeGreaterThanOrEqual(10);
  expect(walls.every((w) => w.source === 'auto')).toBe(true);
  expect(s.view.viewMode).toBe('split');
  const suggested = Object.values(s.doc.openings);
  expect(suggested.length).toBeGreaterThanOrEqual(5);
  expect(suggested.every((o) => o.status === 'suggested')).toBe(true);
  await expect(page.getByTestId('suggestions-bar')).toBeVisible();
  await shot(page, 'detect-5-accepted');

  // 3D has walls but no holes yet: suggestions are not openings
  await settled(page);
  const before = Number(await stat(page, 'wall-triangles'));
  expect(before).toBeGreaterThan(0);

  await page.getByTestId('confirm-all-suggestions').click();
  s = await state(page);
  const openings = Object.values(s.doc.openings);
  expect(openings.every((o) => o.status === 'confirmed')).toBe(true);
  expect(new Set(openings.map((o) => o.type)).size).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId('suggestions-bar')).toBeHidden();
  await settled(page);
  await expect.poll(async () => Number(await stat(page, 'wall-triangles'))).toBeGreaterThan(before);
  await shot(page, 'detect-6-confirmed');

  // one undo takes the confirmations back, the next the whole accept
  await page.keyboard.press('ControlOrMeta+z');
  expect(Object.values((await state(page)).doc.openings).every((o) => o.status === 'suggested')).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  expect(Object.keys((await state(page)).doc.walls)).toHaveLength(0);

  await waitForSaved(page);
  expect(consoleErrors.filter((e) => !/WebGL|GPU/i.test(e))).toEqual([]);
});

test('re-running over existing walls is additive and the proposal dies with a recalibration', async ({
  page,
  request,
}) => {
  await importAndCalibrate(page, request);
  await page.getByRole('button', { name: 'Detect walls' }).first().click();
  await page.getByTestId('detect-run').click();
  await expect(page.getByTestId('proposal-accept')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('proposal-accept').click();
  const count = Object.keys((await state(page)).doc.walls).length;

  // R-20: the same region again proposes (almost) nothing new
  await page.getByRole('button', { name: 'Detect walls' }).first().click();
  await page.getByTestId('detect-run').click();
  await expect(page.getByTestId('proposal-review')).toBeVisible({ timeout: 30_000 });
  const again = await state(page);
  expect(again.proposal?.result.walls.length ?? 0).toBeLessThanOrEqual(Math.ceil(count * 0.15));
  expect(Object.keys(again.doc.walls)).toHaveLength(count);

  // stale proposal: a changed scale clears it with a toast (A§7.10)
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the page's test hook
    (window as any).__hvm.mutateDoc('Recalibrate', (d: any) => {
      d.calibration = { ...d.calibration, lengthCm: d.calibration.lengthCm * 1.1 };
    });
  });
  await expect(page.getByTestId('proposal-review')).toBeHidden();
  expect((await state(page)).proposal).toBeNull();
  expect((await state(page)).toasts.map((t) => t.text)).toContain(
    'Detection proposal discarded because the scale changed.',
  );
});
