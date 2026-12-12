import type { AppStoreApi } from '../store/store';

/**
 * WP-10a: getState, getDoc and mutateDoc (`store.execute(label, recipe)`, post-op validated). Called by loadProject
 * once the store exists. Returns the function that unregisters the hooks.
 */
export function registerStoreHooks(_store: AppStoreApi): () => void {
  // WP-10a: scaffold, registers nothing yet (use registerTestHook from ./hooks)
  return () => {};
}
