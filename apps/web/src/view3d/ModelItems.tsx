import type { Id, Placement } from '@hvm/domain';
import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { getModels } from '../api/endpoints';
import { selectActivePlacements } from '../store/selectors';
import type { AppState, AppStoreApi } from '../store/store';
import { countModelBoxes, fillModelBoxInstances } from './geometry/instances';
import { InstanceLayer, type InstanceSource } from './InstanceLayer';
import { AssetInstances } from './models/AssetInstances';
import { type ModelCacheState, markModelMissing, modelCache, modelPhase, requestModel } from './models/cache';
import { type ItemInputs, selectItemInputs } from './sceneSelectors';
import { useSceneStore } from './sceneStore';

/** Ids of the assets the active layout's model placements use (sorted, so `useShallow` sees an unchanged list). */
const selectModelAssetIds = (s: AppState): Id[] => {
  const ids = new Set<Id>();
  for (const p of selectActivePlacements(s)) if (p.kind === 'model' && p.modelAssetId) ids.add(p.modelAssetId);
  return [...ids].sort();
};

const fetching = new Set<Id>();

/** A placed library model whose asset this project does not hold yet: ask the server once (A§7.9). */
function fetchAssets(store: AppStoreApi, ids: readonly Id[]): void {
  const todo = ids.filter((id) => !fetching.has(id));
  if (todo.length === 0) return;
  for (const id of todo) fetching.add(id);
  getModels(todo)
    .then((assets) => {
      store.getState().addModelAssets(assets);
      const found = new Set(assets.map((a) => a.id));
      for (const id of todo) if (!found.has(id)) markModelMissing(id);
    })
    .catch(() => {
      for (const id of todo) markModelMissing(id, 'The server could not be reached');
    })
    .finally(() => {
      for (const id of todo) fetching.delete(id);
    });
}

/** Model placements that are not drawn from their GLB yet (still loading): plain boxes in the item colour. */
function pendingSource(states: ModelCacheState['states']): InstanceSource<ItemInputs> {
  let last: { placements: readonly Placement[]; result: readonly Placement[] } | null = null;
  const pendingOf = (placements: readonly Placement[]): readonly Placement[] => {
    if (last?.placements !== placements) {
      last = {
        placements,
        result: placements.filter((p) => p.kind === 'model' && modelPhase(states, p) === 'pending'),
      };
    }
    return last.result;
  };
  return {
    select: (s) => {
      const [placements, warned] = selectItemInputs(s);
      return [pendingOf(placements), warned];
    },
    count: ([placements]) => countModelBoxes(placements),
    fill: ([placements, warned], out) => fillModelBoxInstances(placements, warned, out),
  };
}

/**
 * Model placements (A§7.8): every asset is loaded once into a normalised, material-merged template and drawn with
 * instancing (`AssetInstances`). Placements whose file is still loading are plain boxes; missing files are
 * `MissingModelBoxes`.
 */
export function ModelItems() {
  const store = useSceneStore();
  const assetIds = useStore(store, useShallow(selectModelAssetIds));
  const assets = useStore(store, (s) => s.modelAssets);
  const states = useStore(modelCache, (s) => s.states);

  useEffect(() => {
    const unknown: Id[] = [];
    for (const id of assetIds) {
      const asset = assets[id];
      if (asset) requestModel(asset);
      else unknown.push(id);
    }
    fetchAssets(store, unknown);
  }, [assetIds, assets, store]);

  const source = useMemo(() => pendingSource(states), [states]);

  return (
    <>
      {assetIds.map((id) => {
        const state = states[id];
        return state?.status === 'ready' ? <AssetInstances key={id} assetId={id} template={state.template} /> : null;
      })}
      <InstanceLayer name="model-pending" shape="box" source={source} />
    </>
  );
}
