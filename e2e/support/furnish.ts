import type { ProjectDoc } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * A calibrated project with the apartment fixture's walls and doors (what WP-10c and WP-20 will produce through
 * the UI), already on the Furnish step. Returns its id. Seeded through the REST API, so no other WP's UI is needed.
 */
export async function seedFurnishProject(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/projects', { data: { name } });
  expect(created.ok()).toBe(true);
  const bundle = (await created.json()) as { project: { id: string }; rev: number; doc: ProjectDoc };
  const apartment = fixtureDoc.apartment();
  const doc: ProjectDoc = {
    ...bundle.doc,
    calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 },
    walls: apartment.walls,
    openings: apartment.openings,
  };
  const saved = await request.put(`/api/projects/${bundle.project.id}/doc`, { data: { baseRev: bundle.rev, doc } });
  expect(saved.ok()).toBe(true);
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

/** The slice of the store the furnish specs read. */
interface Item {
  id: string;
  name: string;
  kind: string;
  catalogType: string | null;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  xCm: number;
  yCm: number;
  rotationDeg: number;
  locked: boolean;
  color: string;
  libraryItemId: string | null;
  layoutId: string;
  lineageId: string;
}

export interface FurnishHvm {
  getDoc(): { placements: Record<string, Item> };
  getState(): {
    selection: { kind: string; placementIds?: string[] };
    history: { past: unknown[]; future: unknown[] };
    view: { activeLayoutId: string | null };
  };
  worldToClient(view: 'plan', p: { x: number; y: number }): { x: number; y: number } | null;
}

/** All placements of the document, in no particular order. */
export const placementsOf = (page: Page): Promise<Item[]> =>
  page.evaluate(() => Object.values((window as unknown as { __hvm: FurnishHvm }).__hvm.getDoc().placements));

export const selectedIds = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const s = (window as unknown as { __hvm: FurnishHvm }).__hvm.getState().selection;
    return s.kind === 'items' ? (s.placementIds ?? []) : [];
  });

/** Client position of a plan world point (cm). */
export async function planPoint(page: Page, p: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const at = await page.evaluate((q) => (window as unknown as { __hvm: FurnishHvm }).__hvm.worldToClient('plan', q), p);
  if (!at) throw new Error('the plan view is not mounted');
  return at;
}
