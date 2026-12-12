import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from './test';

export const FIXTURE_DIR = path.join(import.meta.dirname, '..', 'fixtures', 'files');
export const fixturePath = (name: string): string => path.join(FIXTURE_DIR, name);

export const unique = (label: string): string =>
  `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Set HVM_SHOTS_DIR to keep screenshots of the flow for a visual review. */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.HVM_SHOTS_DIR;
  if (!dir) return;
  await page.waitForTimeout(300); // let dialogs finish their fade-in
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

export async function createProject(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.post('/api/projects', { data: { name } });
  expect(res.ok()).toBe(true);
  return (await res.json()).project.id;
}

export interface Bundle {
  doc: Record<string, unknown> & { calibration: unknown; walls: Record<string, unknown> };
  rev: number;
  plan: { id: string; originalName: string; widthPx: number; heightPx: number; rasterUrl: string } | null;
  project: { thumbnailUrl: string | null; hasPlan: boolean };
}

export async function getBundle(request: APIRequestContext, id: string): Promise<Bundle> {
  const res = await request.get(`/api/projects/${id}`);
  expect(res.ok()).toBe(true);
  return res.json();
}

/** The parts of the store the import specs read (functions and bitmaps stay inside the page). */
export interface Snapshot {
  tool: string;
  rasterStatus: string;
  camera2D: { cx: number; cy: number; zoom: number } | null;
  plan: {
    id: string;
    originalName: string;
    widthPx: number;
    heightPx: number;
    originalWidthPx: number;
    originalHeightPx: number;
    downscaled: boolean;
    pdfPageCount: number | null;
    originalUrl: string;
    rasterUrl: string;
  } | null;
  calibration: { p1: { x: number; y: number }; p2: { x: number; y: number }; lengthCm: number } | null;
  walls: Record<string, { a: { x: number; y: number }; b: { x: number; y: number }; thicknessCm: number }>;
  save: { status: string; fatal: string | null };
  historyLabels: string[];
}

export function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the page's test hook, typed loosely on purpose
    const s = (window as any).__hvm.getState();
    return {
      tool: s.tool,
      rasterStatus: s.rasterStatus,
      camera2D: s.view.camera2D,
      plan: s.plan,
      calibration: s.doc.calibration,
      walls: s.doc.walls,
      save: { status: s.save.status, fatal: s.save.fatal },
      historyLabels: s.history.past.map((h: { label: string }) => h.label),
    };
  });
}

/** The plan is imported, decoded and fitted into the view. */
export async function waitForPlanReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the page's test hook
    const s = (window as any).__hvm?.getState();
    return s?.plan !== null && s?.rasterStatus === 'ready' && s?.view.camera2D !== null;
  });
}

export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export function readFixture(name: string, mimeType: string): UploadFile {
  return { name, mimeType, buffer: fs.readFileSync(fixturePath(name)) };
}

/** Drops a file on the plan view the way the browser does (a `drop` event carrying a `DataTransfer`). */
export async function dropOnPlan(page: Page, file: UploadFile): Promise<void> {
  await page.evaluate(
    ({ name, mimeType, base64 }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], name, { type: mimeType }));
      const target = document.querySelector('[data-testid="plan-view"]');
      if (!target) throw new Error('no plan view');
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    },
    { name: file.name, mimeType: file.mimeType, base64: file.buffer.toString('base64') },
  );
}

/** Chooses a file through the import flow's file input (what the Browse button opens). */
export async function pickPlan(page: Page, file: UploadFile): Promise<void> {
  await page.getByTestId('plan-file-input').setInputFiles(file);
}

export async function openProject(page: Page, id: string): Promise<void> {
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('workspace')).toBeVisible();
}

/** The client position of a raster pixel while the plan is uncalibrated (world = raster px). */
export async function clientOf(page: Page, p: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const at = await page.evaluate(
    (world) =>
      (
        window as unknown as { __hvm: { worldToClient(v: 'plan', p: unknown): { x: number; y: number } | null } }
      ).__hvm.worldToClient('plan', world),
    p,
  );
  if (!at) throw new Error('the plan view is not mounted');
  return at;
}

/** Waits until the autosave has caught up. */
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-indicator')).toHaveAttribute('data-status', 'saved', { timeout: 6000 });
}

/** Seeds the document through `PUT /doc` (the way specs may set up state without UI of a later package). */
export async function seedDoc(
  request: APIRequestContext,
  id: string,
  edit: (doc: Bundle['doc']) => void,
): Promise<void> {
  const { doc, rev } = await getBundle(request, id);
  edit(doc);
  const res = await request.put(`/api/projects/${id}/doc`, { data: { baseRev: rev, doc } });
  expect(res.ok(), await res.text()).toBe(true);
}

export const WALL = (id: string, ax: number, ay: number, bx: number, by: number) => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: 12,
  heightCm: 260,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
});
