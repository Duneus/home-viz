import type { ItemSpec } from '@hvm/domain';
import type { LibraryItemDto } from '@hvm/shared';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { createLibraryItem, listLibrary } from '../../api/endpoints';
import { showToast } from '../../ui/Toast';

/**
 * The global library (R-34): it belongs to the user, not to a project, so it lives outside the project store and
 * survives opening other projects. Placements are snapshots; nothing here touches a document.
 */
export interface LibraryState {
  items: readonly LibraryItemDto[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** Library item being edited / asked to be deleted (their dialogs live in `LibraryPanel`). */
  editing: LibraryItemDto | null;
  deleting: LibraryItemDto | null;
}

export const libraryStore = createStore<LibraryState>()(() => ({
  items: [],
  status: 'idle',
  editing: null,
  deleting: null,
}));

export const useLibrary = <T>(selector: (s: LibraryState) => T): T => useStore(libraryStore, selector);

let inflight: Promise<void> | null = null;

/** (Re)loads the whole list; the panel filters it locally, so search needs no round trip. */
export function refreshLibrary(): Promise<void> {
  inflight ??= listLibrary()
    .then((items) => libraryStore.setState({ items, status: 'ready' }))
    .catch(() => libraryStore.setState({ status: 'error' }))
    .finally(() => {
      inflight = null;
    });
  if (libraryStore.getState().status !== 'ready') libraryStore.setState({ status: 'loading' });
  return inflight;
}

/** Newest first, the way a user expects to find what they just saved. */
export const sortedLibrary = (items: readonly LibraryItemDto[]): LibraryItemDto[] =>
  [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));

const errorText = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong.');

/** "Save to library" (R-34): from any placement, model placements included. Resolves true when saved. */
export async function saveToLibrary(spec: ItemSpec, onOpen?: () => void): Promise<boolean> {
  try {
    const saved = await createLibraryItem(spec);
    libraryStore.setState((s) => ({ items: [...s.items.filter((i) => i.id !== saved.id), saved], status: 'ready' }));
    showToast({
      message: `Saved "${saved.name}" to the library.`,
      kind: 'success',
      action: onOpen ? { label: 'Open library', onClick: onOpen } : undefined,
    });
    return true;
  } catch (e) {
    showToast({ message: `Could not save to the library. ${errorText(e)}`, kind: 'error' });
    return false;
  }
}
