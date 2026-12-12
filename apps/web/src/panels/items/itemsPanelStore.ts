import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type ItemsTab = 'catalog' | 'library' | 'layout';

/** UI state of the Items drawer. It survives switching between Plan setup and Furnish, and between projects. */
export interface ItemsPanelState {
  open: boolean;
  tab: ItemsTab;
  query: string;
  boxDialogOpen: boolean;
}

export const itemsPanelStore = createStore<ItemsPanelState>()(() => ({
  open: true,
  tab: 'catalog',
  query: '',
  boxDialogOpen: false,
}));

export const useItemsPanel = <T>(selector: (s: ItemsPanelState) => T): T => useStore(itemsPanelStore, selector);

export const showItemsTab = (tab: ItemsTab): void => itemsPanelStore.setState({ tab, open: true });
