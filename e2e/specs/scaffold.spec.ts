import { expect, test } from '../support/test';

test('the e2e server answers /api/health on 127.0.0.1', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ ok: true });
});

test('local requests pass the no-external fixture and about:blank pages load', async ({ page, consoleErrors }) => {
  await page.goto('/api/health');
  await page.setContent('<p>local</p>');
  expect(consoleErrors).toEqual([]);
});
