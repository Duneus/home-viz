import type { ProjectDoc } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { floorPoint } from '../support/drag3d';
import { type FurnishHvm, planPoint } from '../support/furnish';
import { expect, test } from '../support/test';
import { settled } from '../support/view3d';

// WP-50, N-01: split view, 200 placements, 150 walls, shadows on, 1440p. A scripted 5 s drag (in 2D, in 3D) and a 5 s
// orbit must give p95 frame time <= 20 ms. Needs a real GPU: runs in the headed `chromium-gpu` project only
// (`pnpm e2e:perf`), never in CI. The 20 GLB models of the scenario are placeholders here: until WP-41 lands the
// model placements are drawn as boxes.
test.use({ viewport: { width: 2560, height: 1440 } });
test.setTimeout(180_000);

const SCENARIO_MS = 5000;
const P95_BUDGET_MS = 20;

async function seedN01(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/projects', { data: { name: `Perf ${Date.now().toString(36)}` } });
  expect(created.ok()).toBe(true);
  const bundle = (await created.json()) as { project: { id: string }; rev: number; doc: ProjectDoc };
  const doc = fixtureDoc.n01();
  const saved = await request.put(`/api/projects/${bundle.project.id}/doc`, { data: { baseRev: bundle.rev, doc } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const view = await request.put(`/api/projects/${bundle.project.id}/view-state`, {
    data: {
      viewState: {
        step: 'furnish',
        viewMode: 'split',
        activeLayoutId: Object.keys(doc.layouts)[0] ?? null,
        camera2D: null,
        camera3D: null,
        planHidden: false,
      },
    },
  });
  expect(view.ok()).toBe(true);
  return bundle.project.id;
}

interface FrameHooks {
  resetFrameStats(): void;
  frameStats(): { deltasMs: number[] };
}

function summarize(deltas: readonly number[]) {
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? Number.NaN;
  const mean = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
  return {
    frames: deltas.length,
    meanMs: +mean.toFixed(2),
    fps: +(1000 / mean).toFixed(1),
    p50Ms: +at(0.5).toFixed(2),
    p95Ms: +at(0.95).toFixed(2),
    p99Ms: +at(0.99).toFixed(2),
    maxMs: +(sorted[sorted.length - 1] ?? Number.NaN).toFixed(2),
    over20ms: deltas.filter((d) => d > P95_BUDGET_MS).length,
  };
}

const rendered3d = async (page: Page): Promise<number> =>
  Number(await page.getByTestId('view3d').getAttribute('data-frames'));

/**
 * Runs `move(t)` (t = elapsed ms) as fast as the page allows for SCENARIO_MS and returns the frame-time summary plus
 * how many frames the 3D canvas really drew meanwhile (a drag that missed its item would draw none).
 */
async function measure(page: Page, move: (tMs: number) => Promise<void>) {
  await page.evaluate(() => (window as unknown as { __hvm: FrameHooks }).__hvm.resetFrameStats());
  await page.waitForTimeout(300); // lets the recorder start; these frames are discarded below
  await page.evaluate(() => (window as unknown as { __hvm: FrameHooks }).__hvm.resetFrameStats());
  const drawnBefore = await rendered3d(page);
  const t0 = Date.now();
  for (let t = 0; t < SCENARIO_MS; t = Date.now() - t0) await move(t);
  const { deltasMs } = await page.evaluate(() => (window as unknown as { __hvm: FrameHooks }).__hvm.frameStats());
  return { ...summarize(deltasMs), drawn3dFrames: (await rendered3d(page)) - drawnBefore };
}

const circle = (c: { x: number; y: number }, r: number, tMs: number, periodMs = 1600) => ({
  x: c.x + r * Math.cos((2 * Math.PI * tMs) / periodMs),
  y: c.y + r * Math.sin((2 * Math.PI * tMs) / periodMs),
});

test('@perf N-01: p95 frame time while dragging in 2D, dragging in 3D and orbiting', async ({
  page,
  request,
}, testInfo: TestInfo) => {
  const id = await seedN01(request);
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean((window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc)))
    .toBe(true);
  await expect.poll(() => planPoint(page, { x: 0, y: 0 }).then(Boolean)).toBe(true);
  await page.getByTitle('Top view').click();
  await settled(page, 800);

  const doc = await page.evaluate(() => (window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc());
  const items = Object.values(doc.placements);
  expect(items).toHaveLength(200);
  // the item nearest to the middle of the lattice (3600 x 3200 cm): in view of both cameras and far from the edge
  const middle = { x: 1800, y: 1600 };
  const item = items
    .filter((p) => p.kind !== 'model')
    .sort((a, b) => Math.hypot(a.xCm - middle.x, a.yCm - middle.y) - Math.hypot(b.xCm - middle.x, b.yCm - middle.y))[0];
  if (!item) throw new Error('no item');

  const results: Record<string, Awaited<ReturnType<typeof measure>>> = {};
  const gestureKind = (): Promise<string | null> =>
    page.evaluate(
      () =>
        (window as unknown as { __hvm: { getState(): { gesture: { kind: string } | null } } }).__hvm.getState().gesture
          ?.kind ?? null,
    );

  await test.step('drag in 2D (both views repaint from the gesture)', async () => {
    const c = await planPoint(page, { x: item.xCm, y: item.yCm });
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    results['drag-2d'] = await measure(page, async (t) => {
      const p = circle(c, 14, t);
      await page.mouse.move(p.x, p.y);
    });
    expect(await gestureKind(), 'the 2D drag is still running').toBe('item-drag');
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
  });

  await test.step('drag in 3D', async () => {
    const c = await floorPoint(page, { x: item.xCm, y: item.yCm });
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    results['drag-3d'] = await measure(page, async (t) => {
      const p = circle(c, 30, t);
      await page.mouse.move(p.x, p.y);
    });
    expect(await gestureKind(), 'the 3D drag is still running').toBe('item-drag');
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
  });

  await test.step('orbit the 3D camera over the lattice', async () => {
    const box = await page.getByTestId('view3d').boundingBox();
    if (!box) throw new Error('no 3D view');
    // press on the empty margin of the canvas (the lattice does not reach it in the top view)
    const start = { x: box.x + 30, y: box.y + box.height - 30 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    results['orbit-3d'] = await measure(page, async (t) => {
      await page.mouse.move(
        start.x + 200 + 160 * Math.sin((2 * Math.PI * t) / 3000),
        start.y - (120 * (1 - Math.cos((2 * Math.PI * t) / 3000))) / 2,
      );
    });
    await page.mouse.up();
  });

  const report = {
    viewport: await page.evaluate(() => ({
      w: window.innerWidth,
      h: window.innerHeight,
      dpr: window.devicePixelRatio,
    })),
    scenario: 'split, 200 placements (20 model placements drawn as boxes), 150 walls, shadows on',
    budgetP95Ms: P95_BUDGET_MS,
    results,
  };
  console.log(`N-01 frame times\n${JSON.stringify(report, null, 2)}`);
  await testInfo.attach('n01-frame-times.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
  for (const [name, r] of Object.entries(results)) {
    expect(r.frames, `${name}: frames recorded`).toBeGreaterThan(60);
    expect(r.drawn3dFrames, `${name}: the 3D view redrew while the scenario ran`).toBeGreaterThan(60);
    expect(r.p95Ms, `${name}: p95 frame time`).toBeLessThanOrEqual(P95_BUDGET_MS);
  }
});
