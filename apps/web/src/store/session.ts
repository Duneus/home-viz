import type { ViewState } from '@hvm/domain';
import { installKeyboard } from '../editor/keyboard/keymap';
import { toolContextFor } from '../editor/keyboard/toolContext';
import { TOOLS } from '../editor/tools/registry';
import { registerStoreHooks } from '../testing/storeHooks';
import { AutosaveController } from './autosave';
import { buildDiagnostics } from './diagnostics';
import { registerLeaveGuard } from './navigationGuard';
import { createDebouncedPusher } from './persist';
import type { ProjectApi } from './projectApi';
import { cancelRasterLoad } from './rasterLoader';
import { releaseRaster } from './sessionSlice';
import type { AppStoreApi, SaveState } from './store';

export const VIEW_STATE_DELAY_MS = 1000;

export interface SessionOptions {
  api: ProjectApi;
  /** `rev` of the loaded bundle: the `baseRev` of the first save. */
  rev: number;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}

/** Late-bound, so fake timers installed after import are honoured. */
const lateTimeout = ((fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms)) as typeof setTimeout;
const lateClear = ((h: Parameters<typeof clearTimeout>[0]) => globalThis.clearTimeout(h)) as typeof clearTimeout;

/**
 * Everything that lives while a project is open: autosave (docVersion changes), view-state persistence, the
 * keyboard listener, tool deactivation, leave guards, test hooks. Returns the function that tears it all down.
 */
export function startSession(store: AppStoreApi, options: SessionOptions): () => void {
  const { api } = options;
  const setT = options.setTimeout ?? lateTimeout;
  const clearT = options.clearTimeout ?? lateClear;
  const projectId = store.getState().projectId;
  let rev = options.rev;
  let saveToastId: string | null = null;

  const onStatus = (s: SaveState): void => {
    const state = store.getState();
    state.setSaveState(s);
    const failed = s.status === 'error' && s.fatal === null;
    if (failed && saveToastId === null) {
      saveToastId = state.pushToast({
        kind: 'error',
        text: "Changes can't be saved",
        ttlMs: 0,
        action: {
          label: 'Copy diagnostics',
          run: () => void navigator.clipboard?.writeText(buildDiagnostics(store.getState())),
        },
      });
    } else if (!failed && saveToastId !== null) {
      state.dismissToast(saveToastId);
      saveToastId = null;
    }
  };

  const autosave = new AutosaveController({
    save: (req, signal) => api.putDoc(projectId, req, signal),
    getDoc: () => store.getState().doc,
    getRev: () => rev,
    setRev: (r) => {
      rev = r;
    },
    onStatus,
    now: () => Date.now(),
    setTimeout: setT,
    clearTimeout: clearT,
  });

  const viewPusher = createDebouncedPusher<ViewState>({
    put: (view) => api.putViewState(projectId, view),
    delayMs: VIEW_STATE_DELAY_MS,
    setTimeout: setT,
    clearTimeout: clearT,
  });

  const offs: (() => void)[] = [
    store.subscribe(
      (s) => s.docVersion,
      () => autosave.markDirty(),
    ),
    store.subscribe(
      (s) => s.view,
      (view) => viewPusher.schedule(view),
    ),
    store.subscribe(
      (s) => s.tool,
      (_tool, prev) => TOOLS[prev].deactivate?.(toolContextFor(store)),
    ),
    registerLeaveGuard(autosave),
    registerStoreHooks(store),
  ];

  if (typeof window !== 'undefined') {
    offs.push(installKeyboard(store));
    const beforeUnload = (e: BeforeUnloadEvent): void => {
      if (!autosave.hasUnsaved()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onVisibility = (): void => {
      if (document.visibilityState !== 'hidden') return;
      autosave.flushNow().catch(() => {}); // best effort: a fetch with keepalive is capped below our document size
      viewPusher.flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', onVisibility);
    offs.push(() => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  return () => {
    for (const off of offs) off();
    autosave.dispose();
    viewPusher.dispose();
    cancelRasterLoad(store);
    releaseRaster(store.getState().raster);
  };
}
