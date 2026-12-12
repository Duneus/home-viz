import { DEFAULT_VIEW_STATE, type Id, migrateDoc } from '@hvm/domain';
import { startSettingsSync } from './globalStore';
import { httpProjectApi, type ProjectApi } from './projectApi';
import { startRasterLoad } from './rasterLoader';
import { startSession } from './session';
import { type AppStoreApi, createAppStore } from './store';

export interface LoadProjectDeps {
  api?: ProjectApi;
}

let current: { store: AppStoreApi; dispose: () => void } | null = null;
let generation = 0;
let settingsStarted = false;

/** Tears down the open project (autosave, listeners, bitmaps). Call it when the workspace unmounts. */
export function closeProject(store: AppStoreApi): void {
  if (current?.store !== store) return;
  current.dispose();
  current = null;
}

/**
 * Loads the ProjectBundle (doc migrated on read, modelAssets of its placements), creates the store, starts the
 * raster load, autosave, view-state persistence and keyboard handling, and registers the store test hooks. One
 * project is open at a time: loading another closes the previous one. A load that is superseded while its request
 * is in flight (React StrictMode, fast navigation) returns an inert store that nobody should use.
 * Rejects with the API client's error (`status` 404 = no such project).
 */
export async function loadProject(projectId: Id, deps: LoadProjectDeps = {}): Promise<AppStoreApi> {
  const api = deps.api ?? httpProjectApi;
  const mine = ++generation;
  if (current) closeProject(current.store);
  if (!settingsStarted) {
    settingsStarted = true;
    void startSettingsSync(api);
  }
  const bundle = await api.getProject(projectId);
  const store = createAppStore({
    projectId,
    doc: migrateDoc(bundle.doc),
    view: { ...DEFAULT_VIEW_STATE, ...bundle.viewState },
    plan: bundle.plan,
    modelAssets: bundle.modelAssets,
  });
  if (mine !== generation) return store;
  current = { store, dispose: startSession(store, { api, rev: bundle.rev }) };
  void startRasterLoad(store);
  return store;
}
