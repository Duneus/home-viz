import fs from 'node:fs';
import path from 'node:path';
import type { ProjectDoc, Vec2 } from '@hvm/domain';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { makePlanPng, uploadPlan } from './plan';

/** The slice of `window.__hvm` the structure specs use (A§7.13). */
interface StructureHvm {
  getState(): {
    tool: string;
    selection: { kind: string; wallIds?: string[]; openingIds?: string[] };
    history: { past: unknown[]; future: unknown[] };
    docVersion: number;
    view: { camera2D: { cx: number; cy: number; zoom: number } | null };
  };
  getDoc(): ProjectDoc;
  mutateDoc(label: string, recipe: (d: ProjectDoc) => void): void;
  worldToClient(view: 'plan', p: Vec2): { x: number; y: number } | null;
  setCamera2D(cam: { cx: number; cy: number; zoom: number }): void;
}
type HvmWindow = Window & { __hvm: StructureHvm };

/** 1 raster px = 1 cm, so plan coordinates and centimetres are the same numbers in these specs. */
const CALIBRATION = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 } as const;

export interface SeedOptions {
  name: string;
  /** Walls, openings and settings of the project; the scale (1 px = 1 cm) is always set. */
  doc?: Pick<ProjectDoc, 'walls' | 'openings'>;
  /** Plan image size in px (default 1200 x 800); `false` seeds no plan at all. */
  plan?: { width: number; height: number } | false;
}

/** Creates a calibrated project with a plan (and walls) through the REST API; the page is only used to encode the PNG. */
export async function seedProject(page: Page, request: APIRequestContext, opts: SeedOptions): Promise<string> {
  const created = await request.post('/api/projects', { data: { name: opts.name } });
  expect(created.ok()).toBe(true);
  const bundle = (await created.json()) as { project: { id: string }; rev: number; doc: ProjectDoc };
  const id = bundle.project.id;
  const planSize = opts.plan === undefined ? { width: 1200, height: 800 } : opts.plan;
  let rev = bundle.rev;
  if (planSize) {
    if (!page.url().startsWith('http')) await page.goto('/');
    await uploadPlan(request, id, await makePlanPng(page, planSize.width, planSize.height), planSize);
    const fresh = await request.get(`/api/projects/${id}`);
    rev = ((await fresh.json()) as { rev: number }).rev;
  }
  const doc: ProjectDoc = {
    ...bundle.doc,
    calibration: { ...CALIBRATION },
    walls: opts.doc?.walls ?? {},
    openings: opts.doc?.openings ?? {},
  };
  const saved = await request.put(`/api/projects/${id}/doc`, { data: { baseRev: rev, doc } });
  expect(saved.ok(), await saved.text()).toBe(true);
  return id;
}

export const hvmState = (page: Page) => page.evaluate(() => (window as unknown as HvmWindow).__hvm.getState());
export const hvmDoc = (page: Page) => page.evaluate(() => (window as unknown as HvmWindow).__hvm.getDoc());

/** Client coordinates of a plan point (cm), through the plan view's own viewport. */
export async function clientOf(page: Page, world: Vec2): Promise<{ x: number; y: number }> {
  const at = await page.evaluate((p) => (window as unknown as HvmWindow).__hvm.worldToClient('plan', p), world);
  if (!at) throw new Error('the plan view is not mounted');
  return at;
}

export async function clickWorld(
  page: Page,
  world: Vec2,
  opts: { modifiers?: ('Shift' | 'Alt')[] } = {},
): Promise<void> {
  const at = await clientOf(page, world);
  for (const key of opts.modifiers ?? []) await page.keyboard.down(key);
  await page.mouse.click(at.x, at.y);
  for (const key of opts.modifiers ?? []) await page.keyboard.up(key);
}

export async function hoverWorld(page: Page, world: Vec2): Promise<void> {
  const at = await clientOf(page, world);
  await page.mouse.move(at.x, at.y);
}

/** Press at `from`, move through a few intermediate points, release at `to` (all plan coordinates). */
export async function dragWorld(page: Page, from: Vec2, to: Vec2, opts: { hold?: 'Alt' } = {}): Promise<void> {
  const a = await clientOf(page, from);
  const b = await clientOf(page, to);
  await page.mouse.move(a.x, a.y);
  if (opts.hold) await page.keyboard.down(opts.hold);
  await page.mouse.down();
  for (const t of [0.25, 0.5, 0.75, 1]) await page.mouse.move(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  await page.mouse.up();
  if (opts.hold) await page.keyboard.up(opts.hold);
}

/** Fixes the 2D camera so screenshots and clicks do not depend on the fitted zoom. */
export async function setCamera(page: Page, cam: { cx: number; cy: number; zoom: number }): Promise<void> {
  await page.evaluate((c) => (window as unknown as HvmWindow).__hvm.setCamera2D(c), cam);
  await expect.poll(async () => (await hvmState(page)).view.camera2D?.zoom).toBeCloseTo(cam.zoom, 5);
}

/** Set HVM_SHOTS_DIR to keep screenshots of the states of a spec for a visual review. */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.HVM_SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

export const wallCount = async (page: Page) => Object.keys((await hvmDoc(page)).walls).length;
export const openingCount = async (page: Page) => Object.keys((await hvmDoc(page)).openings).length;
