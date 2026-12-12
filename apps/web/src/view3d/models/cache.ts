import type { Id, Placement, Quat } from '@hvm/domain';
import type { ModelAssetDto } from '@hvm/shared';
import { createStore } from 'zustand/vanilla';
import { buildNormalized, loadGltf, prepareScene } from './normalize';
import { bakeTemplate, type ModelTemplate } from './template';

/** What the scene knows about one model asset. */
export type ModelState =
  | { status: 'loading' }
  | { status: 'ready'; template: ModelTemplate }
  /** The file is gone or unreadable: the placement stays (movable, exported) and shows a placeholder (A§7). */
  | { status: 'missing'; reason: string };

export interface ModelCacheState {
  states: Readonly<Record<Id, ModelState>>;
}

/** Observable cache of normalised model templates, one per asset id; assets are immutable, so entries never expire. */
export const modelCache = createStore<ModelCacheState>()(() => ({ states: {} }));

const set = (id: Id, state: ModelState) => modelCache.setState((s) => ({ states: { ...s.states, [id]: state } }));

/** The unit template is built with this size (W x H x D, cm); a placement scales it by (W, H, D) / 100. */
export const UNIT_DIMS = { widthCm: 100, depthCm: 100, heightCm: 100 } as const;

/** Fetch, parse, orient, normalise to the unit box and bake one asset. Throws on any failure. */
export async function buildTemplate(buf: ArrayBuffer, orientation: Quat): Promise<ModelTemplate> {
  const root = prepareScene(await loadGltf(buf));
  const { group } = buildNormalized(root, orientation, UNIT_DIMS);
  return bakeTemplate(group);
}

export type Fetcher = (url: string) => Promise<ArrayBuffer>;

const fetchBytes: Fetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 404 ? 'Model file missing' : `The server answered ${res.status}`);
  return res.arrayBuffer();
};

/** Loads `asset` once (idempotent). `fetcher` is a test seam. */
export function requestModel(asset: ModelAssetDto, fetcher: Fetcher = fetchBytes): void {
  if (modelCache.getState().states[asset.id]) return;
  set(asset.id, { status: 'loading' });
  fetcher(asset.fileUrl)
    .then((buf) => buildTemplate(buf, asset.orientation))
    .then((template) => set(asset.id, { status: 'ready', template }))
    .catch((e: unknown) => set(asset.id, { status: 'missing', reason: e instanceof Error ? e.message : String(e) }));
}

/** An asset that the server does not know (deleted, never fetched): its placements show the placeholder. */
export function markModelMissing(id: Id, reason = 'Model file missing'): void {
  if (modelCache.getState().states[id]?.status === 'ready') return;
  set(id, { status: 'missing', reason });
}

/** Test seam: forget every asset. */
export function resetModelCache(): void {
  modelCache.setState({ states: {} });
}

export type ModelPhase = 'ready' | 'pending' | 'missing';

/** How a model placement is drawn right now: its GLB, a plain box while loading, or the missing-file placeholder. */
export function modelPhase(states: ModelCacheState['states'], p: Pick<Placement, 'modelAssetId'>): ModelPhase {
  const state = p.modelAssetId ? states[p.modelAssetId] : undefined;
  if (!p.modelAssetId) return 'missing';
  if (state?.status === 'ready') return 'ready';
  return state?.status === 'missing' ? 'missing' : 'pending';
}
