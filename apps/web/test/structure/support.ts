import { DEFAULT_VIEW_STATE, type Id, type ProjectDoc, type Vec2 } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { hitTest } from '../../src/plan2d/hit';
import { selectPlanInput } from '../../src/plan2d/planInput';
import { type AppStoreApi, createAppStore } from '../../src/store/store';

/** A calibrated Plan setup project (1 px = 1 cm) around `doc`, with 1 screen px = 1 cm so tolerances are in cm. */
export function setupStore(doc: ProjectDoc = fixtureDoc.empty()): AppStoreApi {
  return createAppStore({
    projectId: 'proj-1',
    doc: { ...doc, calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 } },
    view: { ...DEFAULT_VIEW_STATE, step: 'setup', viewMode: '2d', activeLayoutId: 'layout-1' },
    plan: null,
    modelAssets: [],
  });
}

export function ctxOf(store: AppStoreApi): ToolContext {
  return {
    store,
    hitTest: (world, tolPx = 6) => hitTest(world, tolPx, selectPlanInput(store.getState())),
    requestText: () => {},
  };
}

export const ptr = (p: Vec2, o: Partial<PointerInput> = {}): PointerInput => ({
  world: p,
  screen: p,
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1,
  view: '2d',
  ...o,
});

export const key = (k: string, o: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o }) as KeyboardEvent;

export const steps = (store: AppStoreApi) => store.getState().history.past.length;
export const wallsOf = (store: AppStoreApi) => Object.values(store.getState().doc.walls);
export const openingsOf = (store: AppStoreApi) => Object.values(store.getState().doc.openings);
export const toastTexts = (store: AppStoreApi) => store.getState().toasts.map((t) => t.text);
export const selectOpenings = (store: AppStoreApi, ...ids: Id[]) =>
  store.getState().setSelection({ kind: 'structure', wallIds: [], openingIds: ids });
export const selectWalls = (store: AppStoreApi, ...ids: Id[]) =>
  store.getState().setSelection({ kind: 'structure', wallIds: ids, openingIds: [] });
