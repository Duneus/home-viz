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
const MAX_VISIBLE = 4;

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
  const kept = item.key === null ? toasts : toasts.filter((t) => t.key !== item.key);
  toasts = [...kept, item].slice(-MAX_VISIBLE);
  emit();
  return item.id;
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
