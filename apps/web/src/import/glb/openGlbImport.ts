import { createStore } from 'zustand/vanilla';

/** Whether the import dialog is showing. A plain store, so it can be opened from anywhere (library tab, inspector). */
export const glbImportStore = createStore<{ open: boolean }>()(() => ({ open: false }));

/** Opens the GLB import dialog (R-35). `LibraryPanel` hosts it, so it needs an open workspace. */
export function openGlbImport(): void {
  glbImportStore.setState({ open: true });
}
