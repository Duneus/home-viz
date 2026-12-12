import type { AppStoreApi } from '../store/store';
import { registerTestHook } from './hooks';

/**
 * `getState`, `getDoc` and `mutateDoc` (A§7.13). `mutateDoc` is `store.execute(label, recipe)` and always validates
 * the result with `ProjectDocSchema` (also in a production build), so an E2E spec cannot seed an invalid document.
 * Called by `loadProject` once the store exists. Returns the function that unregisters the hooks.
 */
export function registerStoreHooks(store: AppStoreApi): () => void {
  const offs = [
    registerTestHook('getState', () => store.getState()),
    registerTestHook('getDoc', () => store.getState().doc),
    registerTestHook('mutateDoc', (label, recipe) => store.getState().execute(label, recipe, { validate: true })),
  ];
  return () => {
    for (const off of offs) off();
  };
}
