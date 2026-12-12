import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export interface OverlayState {
  open: boolean;
  setOpen(open: boolean): void;
  toggle(): void;
}

/** Visibility of the '?' shortcut overlay (A§7.5). Session-only UI state, shared by the action and the component. */
export const shortcutOverlayStore = createStore<OverlayState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

export function useShortcutOverlayOpen(): boolean {
  return useStore(shortcutOverlayStore, (s) => s.open);
}
