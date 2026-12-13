/**
 * Toast state lives outside React so store code (autosave, exports) can raise toasts without a hook.
 * `ToastRegion` (Toast.tsx) renders it; mount it once, in main.tsx.
 */
export type ToastKind = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: string;
  kind?: ToastKind;
  action?: ToastAction;
  /** Auto-dismiss delay (default 6 s, §5.5); `null` keeps the toast until dismissed. */
  durationMs?: number | null;
  /** A toast with the same key replaces the earlier one instead of stacking (e.g. "Not saved - retrying"). */
  key?: string;
}

export interface ToastItem {
  id: number;
  key: string | null;
  message: string;
  kind: ToastKind;
  action: ToastAction | null;
  durationMs: number | null;
}

export const DEFAULT_TOAST_MS = 6000;
/** Plain information (no action to reach for) goes away sooner than this, so it never lingers over the work. */
const INFO_TOAST_MAX_MS = 5000;
/** Toasts stay few: a new one pushes the oldest out. */
export const MAX_VISIBLE_TOASTS = 2;

let nextId = 1;
let toasts: readonly ToastItem[] = [];
const listeners = new Set<() => void>();
let raiseHandler: (() => void) | null = null;

function emit(): void {
  for (const l of listeners) l();
}

export function showToast(opts: ToastOptions): number {
  const item: ToastItem = {
    id: nextId++,
    key: opts.key ?? null,
    message: opts.message,
    kind: opts.kind ?? 'info',
    action: opts.action ?? null,
    durationMs: opts.durationMs === undefined ? DEFAULT_TOAST_MS : opts.durationMs,
  };
  if (item.kind === 'info' && !item.action && item.durationMs !== null) {
    item.durationMs = Math.min(item.durationMs, INFO_TOAST_MAX_MS);
  }
  // The same key, or the same words, replace the earlier toast instead of stacking beside it.
  const kept = toasts.filter(
    (t) => !(item.key !== null && t.key === item.key) && !(t.message === item.message && t.kind === item.kind),
  );
  toasts = evictOldest([...kept, item]);
  emit();
  return item.id;
}

/** Trims to the visible maximum, oldest first; a toast that stays until dismissed (a persistent error) goes last. */
function evictOldest(list: readonly ToastItem[]): readonly ToastItem[] {
  const next = [...list];
  while (next.length > MAX_VISIBLE_TOASTS) {
    const i = next.findIndex((t) => t.durationMs !== null);
    next.splice(Math.max(i, 0), 1);
  }
  return next;
}

export function dismissToast(id: number): void {
  if (!toasts.some((t) => t.id === id)) return;
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function dismissToastByKey(key: string): void {
  const next = toasts.filter((t) => t.key !== key);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

export function clearToasts(): void {
  toasts = [];
  emit();
}

export function getToasts(): readonly ToastItem[] {
  return toasts;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The region is a popover (top layer) so it stays above modal dialogs; dialogs call this after opening. */
export function onRaiseToasts(handler: (() => void) | null): void {
  raiseHandler = handler;
}
export function raiseToasts(): void {
  raiseHandler?.();
}
