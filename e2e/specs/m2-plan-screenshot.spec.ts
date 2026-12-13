import { fixtureDoc } from '@hvm/domain/testing';
import { clickWorld, hvmState, seedProject, setCamera } from '../support/structure';
import { expect, test } from '../support/test';

// Canvas2D renders identically from run to run on one machine; baselines are chromium-darwin like the 3D ones.
test.use({ viewport: { width: 1280, height: 800 } });

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/** The DOM overlays on the canvas (hint, zoom buttons) are not part of the baseline. */
const HIDE_OVERLAYS = '[data-testid=plan-hint], [aria-label=Zoom] { visibility: hidden !important }';

async function open2d(
  page: import('@playwright/test').Page,
  id: string,
  cam: { cx: number; cy: number; zoom: number },
) {
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect.poll(async () => (await hvmState(page)).view.camera2D).not.toBeNull();
  await page.keyboard.press('1'); // 2D only
  await expect(page.getByTestId('split-pane')).toBeHidden();
  await setCamera(page, cam);
  await page.addStyleTag({ content: HIDE_OVERLAYS });
}

test('the apartment fixture draws joined walls, door arcs and window lines', async ({
  page,
  request,
  consoleErrors,
}) => {
  await page.goto('/');
  const apartment = fixtureDoc.apartment();
  const id = await seedProject(page, request, { name: unique('Apartment'), plan: false, doc: apartment });
  await open2d(page, id, { cx: 450, cy: 335, zoom: 0.9 });
  await expect(page.getByTestId('plan-canvas')).toHaveScreenshot('apartment-plan.png', {
    maxDiffPixelRatio: 0.01,
  });
  expect(consoleErrors).toEqual([]);
});

test('suggested openings are dashed, a confirmed passage is a bare gap, the selection shows handles and lengths', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const id = await seedProject(page, request, {
    name: unique('Suggestions'),
    plan: false,
    doc: fixtureDoc.withSuggestedOpenings(),
  });
  await open2d(page, id, { cx: 180, cy: 150, zoom: 1.5 });
  // confirm the unknown suggestion as a passage through the inspector, then select a wall for its handles and length
  await clickWorld(page, { x: 200, y: 300 }); // s-unknown on the bottom wall (offset 200 from its start at x = 400)
  await expect(page.getByTestId('suggestion-callout')).toBeVisible();
  await page.getByTestId('confirm-passage').click();
  await clickWorld(page, { x: 400, y: 60 }); // the east wall
  await expect(page.getByTestId('wall-inspector')).toBeVisible();
  // a project opened with suggestions waiting offers "Confirm all suggestions" (it is part of the picture)
  await expect(page.getByTestId('suggestions-bar')).toContainText('2 suggested openings');
  await expect(page.getByTestId('plan-canvas')).toHaveScreenshot('suggested-openings-plan.png', {
    maxDiffPixelRatio: 0.01,
  });
});
