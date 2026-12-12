import { useEffect } from 'react';
import { type AppStoreApi, type Toast, useAppStoreApi } from '../store/store';
import { dismissToastByKey, showToast, type ToastKind } from '../ui/toastStore';

const KINDS: Record<Toast['kind'], ToastKind> = { info: 'info', warning: 'info', error: 'error' };
const keyOf = (t: Toast) => `store:${t.id}`;

/**
 * Shows the store's toast queue (autosave failures, action errors, availability hints) in the app's toast region.
 * A store toast lives `ttlMs` (0 = until dismissed): the store removes it then, and so does this bridge. The region
 * keeps its own hover-to-pause countdown, which only matters for the same duration.
 */
export function mirrorToasts(store: AppStoreApi): () => void {
  const shown = new Set<string>();
  const sync = (toasts: readonly Toast[]) => {
    const live = new Set(toasts.map(keyOf));
    for (const t of toasts) {
      if (shown.has(keyOf(t))) continue;
      shown.add(keyOf(t));
      showToast({
        key: keyOf(t),
        message: t.text,
        kind: KINDS[t.kind],
        durationMs: t.ttlMs > 0 ? t.ttlMs : null,
        action: t.action ? { label: t.action.label, onClick: t.action.run } : undefined,
      });
    }
    for (const key of [...shown]) {
      if (live.has(key)) continue;
      shown.delete(key);
      dismissToastByKey(key);
    }
  };
  sync(store.getState().toasts);
  const unsubscribe = store.subscribe((s) => s.toasts, sync);
  return () => {
    unsubscribe();
    for (const key of shown) dismissToastByKey(key); // the project is closing; its toasts go with it
  };
}

export function ToastBridge() {
  const store = useAppStoreApi();
  useEffect(() => mirrorToasts(store), [store]);
  return null;
}
