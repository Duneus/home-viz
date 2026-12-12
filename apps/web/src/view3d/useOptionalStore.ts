import type { AppStoreApi } from '../store/store';
import { useAppStoreApi } from '../store/store';

/**
 * The open project's store, or null outside an `<AppStoreProvider>` (the workspace scaffold mounts the 3D view and
 * the export menu before a project is loaded, and component tests render them bare).
 */
export function useOptionalAppStoreApi(): AppStoreApi | null {
  try {
    // biome-ignore lint/correctness/useHookAtTopLevel: the hook runs unconditionally; try/catch only turns "no provider" into null
    return useAppStoreApi();
  } catch {
    return null;
  }
}
