import type { AppStoreApi } from '../../store/store';

type HookHost = typeof globalThis & { __hvm?: { getState?: () => ReturnType<AppStoreApi['getState']> } };

/**
 * The open project's store, or null on Home. The import dialog is mounted outside the workspace's React tree (no
 * provider), so it reaches the store through the `getState` hook that `loadProject` registers for every session. Only
 * `getState` is available; that is all `placeSpec` and the model-asset bookkeeping use.
 */
export function activeStore(): AppStoreApi | null {
  const getState = (globalThis as HookHost).__hvm?.getState;
  if (!getState) return null;
  return { getState } as unknown as AppStoreApi;
}
