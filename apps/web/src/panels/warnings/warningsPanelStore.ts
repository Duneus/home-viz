import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export interface WarningsPanelState {
  open: boolean;
  /** Bumped by the status bar: the panel scrolls itself into view. */
  reveal: number;
}

/** UI state of the warnings panel: it stays as the user left it between projects. */
export const warningsPanelStore = createStore<WarningsPanelState>()(() => ({ open: true, reveal: 0 }));

export const useWarningsPanel = <T>(selector: (s: WarningsPanelState) => T): T =>
  useStore(warningsPanelStore, selector);

/** Opens the panel and asks it to show itself (the status bar count calls this). */
export const revealWarnings = (): void => warningsPanelStore.setState((s) => ({ open: true, reveal: s.reveal + 1 }));
