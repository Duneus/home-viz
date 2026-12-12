import { fixtureDoc } from '@hvm/domain/testing';
import { clickWorld, hvmDoc, hvmState, seedProject, setCamera, shot } from '../support/structure';
import { expect, test } from '../support/test';
import { settled, stat, view3d } from '../support/view3d';

// R-21 in the real UI: detection-style suggestions on the L room are confirmed by type or dismissed (the WebGL
// assertions follow the 3D walls: a confirmed opening is a hole, a suggestion is not).
test.describe.configure({ retries: 1 });
test.use({ viewport: { width: 1440, height: 860 } });

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

test('suggested openings: confirm as window and as passage, dismiss one; 3D gets a hole only when confirmed', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, {
    name: unique('Suggestions'),
    plan: false,
    doc: fixtureDoc.withSuggestedOpenings(),
  });
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(async () => (await hvmState(page)).view.camera2D).not.toBeNull();
  await setCamera(page, { cx: 200, cy: 150, zoom: 0.9 });
  await settled(page);
  const triangles = async () => Number(await stat(page, 'wall-triangles'));
  const base = await triangles();
  await shot(page, 'suggest-1-before');

  // s-window (east wall, offset 150): confirm as a window; the dashed outline becomes a real hole
  await clickWorld(page, { x: 400, y: 150 });
  await expect(page.getByTestId('suggestion-callout')).toBeVisible();
  await page.getByTestId('confirm-window').click();
  await expect(page.getByTestId('suggestion-callout')).toBeHidden();
  let doc = await hvmDoc(page);
  expect(doc.openings['s-window']).toMatchObject({ status: 'confirmed', type: 'window', sillCm: 90, heightCm: 120 });
  await expect.poll(triangles).toBeGreaterThan(base);

  // s-unknown (bottom wall, offset 200): a passage, no door leaf
  await clickWorld(page, { x: 200, y: 300 });
  await page.getByTestId('confirm-passage').click();
  doc = await hvmDoc(page);
  expect(doc.openings['s-unknown']).toMatchObject({ status: 'confirmed', type: 'passage', sillCm: 0, heightCm: 205 });
  await expect(page.getByTestId('opening-type')).toHaveValue('passage');
  await expect(page.getByTestId('flip-swing')).toHaveCount(0);

  // s-door (top wall, offset 100): dismiss
  await settled(page);
  const withHoles = await triangles();
  await clickWorld(page, { x: 100, y: 0 });
  await page.getByTestId('dismiss-opening').click();
  expect((await hvmDoc(page)).openings['s-door']).toBeUndefined();
  await settled(page);
  expect(await triangles()).toBe(withHoles); // it was never a hole

  await shot(page, 'suggest-2-after');
  // dismissing is one undo step
  await page.keyboard.press('ControlOrMeta+z');
  expect((await hvmDoc(page)).openings['s-door']?.status).toBe('suggested');
  await expect(view3d(page)).toBeVisible();
  expect(consoleErrors.filter((e) => !/WebGL|GPU/i.test(e))).toEqual([]);
});
