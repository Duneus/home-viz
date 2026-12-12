import type { Page } from '@playwright/test';

export interface Plan {
  x: number;
  y: number;
}

interface Hooks3d {
  floorToClient(p: Plan): { x: number; y: number } | null;
  getState(): {
    gesture: { preview: { placements: Record<string, { xCm: number; yCm: number; rotationDeg: number }> } } | null;
    view: { camera3D: unknown };
  };
}

/** Client position of a floor point of the plan (cm) in the 3D view. */
export async function floorPoint(page: Page, p: Plan): Promise<Plan> {
  const at = await page.evaluate((q) => (window as unknown as { __hvm: Hooks3d }).__hvm.floorToClient(q), p);
  if (!at) throw new Error('the 3D view is not mounted');
  return at;
}

/** Where the running drag has put the item (the gesture preview), or null when no drag runs. */
export const livePose = (page: Page, id: string) =>
  page.evaluate((i) => {
    const p = (window as unknown as { __hvm: Hooks3d }).__hvm.getState().gesture?.preview.placements[i];
    return p ? { x: p.xCm, y: p.yCm, rotationDeg: p.rotationDeg } : null;
  }, id);

export const camera3D = (page: Page): Promise<unknown> =>
  page.evaluate(() => (window as unknown as { __hvm: Hooks3d }).__hvm.getState().view.camera3D);

/**
 * Screen pixels per plan cm around `at`, as a 2x2 matrix [[dx/dX, dx/dY], [dy/dX, dy/dY]] measured on the floor with
 * `floorToClient`. A drag moves the item on the plane through the point that was pressed, which sits above the floor,
 * so this is only an estimate; `moveItemTo` closes the loop with the live pose.
 */
async function jacobian(page: Page, at: Plan) {
  const [o, px, py] = await Promise.all([
    floorPoint(page, at),
    floorPoint(page, { x: at.x + 10, y: at.y }),
    floorPoint(page, { x: at.x, y: at.y + 10 }),
  ]);
  return { a: (px.x - o.x) / 10, b: (py.x - o.x) / 10, c: (px.y - o.y) / 10, d: (py.y - o.y) / 10 };
}

/**
 * With the mouse button already down on item `id` (pointer at `from`, client px; the item stands at `start`): moves
 * the pointer until the live pose is within `tolCm` of `to`, correcting with the measured pose each round. It stops
 * when a round brings no progress (a snap holds the item). Returns the pointer position.
 */
export async function moveItemTo(
  page: Page,
  id: string,
  from: Plan,
  start: Plan,
  to: Plan,
  tolCm = 0.5,
): Promise<Plan> {
  let pointer = from;
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 10; round++) {
    const pose = await livePose(page, id);
    const here = pose ? { x: pose.x, y: pose.y } : start;
    const err = { x: to.x - here.x, y: to.y - here.y };
    const dist = Math.hypot(err.x, err.y);
    if (pose && (dist <= tolCm || dist > best - 0.2)) break;
    best = pose ? dist : best;
    const { a, b, c, d } = await jacobian(page, here);
    pointer = { x: pointer.x + a * err.x + b * err.y, y: pointer.y + c * err.x + d * err.y };
    await page.mouse.move(pointer.x, pointer.y, { steps: 4 });
  }
  return pointer;
}
