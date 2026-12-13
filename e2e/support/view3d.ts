import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** The 3D view container; `data-*` attributes mirror scene facts (wall bounds, floor mode, instance counts, frames). */
export const view3d = (page: Page): Locator => page.getByTestId('view3d');

export async function stat(page: Page, name: string): Promise<string | null> {
  return view3d(page).getAttribute(`data-${name}`);
}

/** The first 3D frame is compiled in software GL and can block the main thread for seconds: be generous. */
const READY_TIMEOUT = 45_000;

/** Waits until the first frame has been rendered (`data-ready`, set by the scene after its first render). */
export async function ready3d(page: Page): Promise<void> {
  await expect(view3d(page)).toHaveAttribute('data-ready', 'true', { timeout: READY_TIMEOUT });
}

/** Waits until the page has booted: the `__hvm` hooks are installed and the 3D view has rendered once. */
export async function appReady(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => Boolean((window as unknown as { __hvm?: { getDoc?: unknown } }).__hvm?.getDoc)), {
      timeout: READY_TIMEOUT,
    })
    .toBe(true);
  await ready3d(page);
}

/** Waits until the first frames are rendered and no new frame arrives for `quietMs` (the demand loop is idle). */
export async function settled(page: Page, quietMs = 400): Promise<void> {
  await ready3d(page);
  await expect(view3d(page)).toHaveAttribute('data-frames', /^[1-9]/, { timeout: 20_000 });
  let last = '';
  let since = Date.now();
  await expect
    .poll(
      async () => {
        const now = (await stat(page, 'frames')) ?? '';
        if (now !== last) {
          last = now;
          since = Date.now();
        }
        return Date.now() - since >= quietMs;
      },
      { timeout: READY_TIMEOUT },
    )
    .toBe(true);
}

/** The test hooks the 3D specs use (A§7.13); the page owns the real types. */
export interface Hvm {
  mutateDoc(label: string, recipe: (d: DocLike) => void): void;
  getDoc(): DocLike;
  loseContext(): void;
}

/** The slice of ProjectDoc the specs touch. */
export interface DocLike {
  walls: Record<string, { a: { x: number; y: number }; b: { x: number; y: number } }>;
  settings: { floorShowsPlan: boolean; cutaway: boolean; shadows: boolean };
}

/** Parses width and height out of a PNG's IHDR chunk. */
export function pngSize(buf: Buffer): { width: number; height: number } {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
