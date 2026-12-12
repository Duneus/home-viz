import { type AppSettings, DEFAULT_APP_SETTINGS } from '@hvm/domain';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { createDebouncedPusher } from './persist';
import type { ProjectApi } from './projectApi';

export interface GlobalState {
  /** Snapping, grid and split ratio: global, persisted through `PUT /api/settings` (A§7.4). */
  settings: AppSettings;
  setSettings(patch: Partial<AppSettings>): void;
}

/** Survives navigation between Home and workspaces (A§7.1). Project list and library join it in their own WPs. */
export const globalStore = createStore<GlobalState>()((set, get) => ({
  settings: DEFAULT_APP_SETTINGS,
  setSettings(patch) {
    const cur = get().settings;
    const changed = (Object.keys(patch) as (keyof AppSettings)[]).some((k) => patch[k] !== cur[k]);
    if (changed) set({ settings: { ...cur, ...patch } });
  },
}));

export function useGlobalStore<T>(selector: (s: GlobalState) => T): T {
  return useStore(globalStore, selector);
}

/**
 * Loads the settings once and persists later changes (debounced 1 s, fire-and-forget). Returns the function that
 * stops persisting. A failed load keeps the defaults.
 */
export async function startSettingsSync(api: Pick<ProjectApi, 'getSettings' | 'putSettings'>): Promise<() => void> {
  try {
    globalStore.setState({ settings: await api.getSettings() });
  } catch {
    // the defaults stay; the next change still tries to save
  }
  const pusher = createDebouncedPusher<AppSettings>({
    put: (v) => api.putSettings(v),
    delayMs: 1000,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  const unsubscribe = globalStore.subscribe((s, prev) => {
    if (s.settings !== prev.settings) pusher.schedule(s.settings);
  });
  return () => {
    unsubscribe();
    pusher.dispose();
  };
}
