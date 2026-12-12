import { createContext, useContext } from 'react';
import type { AppStoreApi } from '../store/store';

/**
 * The app store, re-provided inside the r3f `<Canvas>` (it hosts its own React root, so ancestor contexts are not
 * guaranteed to cross it). `View3D` fills it; every scene component reads it with `useSceneStore`.
 */
export const SceneStoreContext = createContext<AppStoreApi | null>(null);

export function useSceneStore(): AppStoreApi {
  const store = useContext(SceneStoreContext);
  if (!store) throw new Error('useSceneStore must be used inside <View3D>');
  return store;
}
