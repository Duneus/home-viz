import { createStore } from 'zustand/vanilla';

/** Whether the import dialog is showing. A plain store, so it can be opened from anywhere (library tab, inspector). */
export const glbImportStore = createStore<{ open: boolean }>()(() => ({ open: false }));

let mounted = false;

/**
 * Opens the GLB import dialog (R-35). The dialog lives in its own React root, mounted on first use and loaded lazily
 * (three's loaders and the preview canvas are not needed until someone imports a model). It needs no provider: the
 * open project's store is reached through `activeStore`.
 */
export function openGlbImport(): void {
  glbImportStore.setState({ open: true });
  if (mounted) return;
  mounted = true;
  void import('./mountHost').then(({ mountGlbImportHost }) => mountGlbImportHost());
}
