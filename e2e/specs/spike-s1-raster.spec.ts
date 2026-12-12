import { execSync } from 'node:child_process';
import { type HvmWindow, makePlanPng, uploadPlan } from '../support/plan';
import { expect, test } from '../support/test';

/**
 * Spike S1 (A§12): one full-resolution ImageBitmap for an 8000 x 6000 plan. Measures decode-to-ready time, the frame
 * interval of scripted pan and zoom, and the memory of the browser processes. Skipped unless HVM_SPIKE=1:
 *
 *   HVM_SPIKE=1 HVM_E2E_PORT=5210 pnpm exec playwright test --config <config with chromium + webkit> specs/spike-s1-raster.spec.ts
 */
test.skip(!process.env.HVM_SPIKE, 'spike: set HVM_SPIKE=1');

/** Resident memory (MB) of every process started from the Playwright browser downloads. */
function browserRssMb(): number {
  const out = execSync('ps -axo rss=,command=', { encoding: 'utf8' });
  let kb = 0;
  for (const line of out.split('\n')) {
    if (!line.includes('ms-playwright')) continue;
    kb += Number(line.trim().split(/\s+/)[0]) || 0;
  }
  return Math.round(kb / 1024);
}

test('S1: 8000 x 6000 single bitmap, pan and zoom frame times and memory', async ({ page, request, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto('/');
  const size = { width: 8000, height: 6000 };
  const png = await makePlanPng(page, size.width, size.height);
  const res = await request.post('/api/projects', { data: { name: `S1 ${browserName} ${Date.now()}` } });
  const id = (await res.json()).project.id;
  await uploadPlan(request, id, png, size);

  const rssBefore = browserRssMb();
  const started = Date.now();
  await page.goto(`/p/${id}`);
  await page.waitForFunction(() => (window as unknown as HvmWindow).__hvm?.getState().rasterStatus === 'ready');
  const readyMs = Date.now() - started;
  await page.waitForTimeout(500);
  const rssLoaded = browserRssMb();

  const stats = await page.evaluate(async () => {
    const hvm = (window as unknown as HvmWindow).__hvm;
    const start = hvm.getState().view.camera2D;
    if (!start) throw new Error('no camera');
    const frames: number[] = [];
    let last = performance.now();
    const t0 = last;
    const DURATION = 4000;
    await new Promise<void>((done) => {
      const tick = (now: number) => {
        frames.push(now - last);
        last = now;
        const t = (now - t0) / DURATION;
        if (t >= 1) return done();
        // Zoom between 12 % and 400 % (crossing the overview/full switch at 25 %) while panning in a circle.
        const zoom = 0.12 * 33 ** (0.5 - 0.5 * Math.cos(t * Math.PI * 4));
        hvm.setCamera2D({ cx: 4000 + Math.cos(t * 9) * 1500, cy: 3000 + Math.sin(t * 9) * 1200, zoom });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const sorted = [...frames.slice(2)].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
    return { frames: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted.at(-1) ?? 0 };
  });
  const rssAfter = browserRssMb();
  const r = (n: number) => Math.round(n * 10) / 10;
  console.log(
    `S1 ${browserName}: ready ${readyMs} ms; frame interval ms p50 ${r(stats.p50)} p95 ${r(stats.p95)} p99 ${r(stats.p99)} max ${r(stats.max)} (${stats.frames} frames); browser RSS MB before ${rssBefore}, loaded ${rssLoaded}, after pan/zoom ${rssAfter}`,
  );
  expect(stats.frames).toBeGreaterThan(30);
});
