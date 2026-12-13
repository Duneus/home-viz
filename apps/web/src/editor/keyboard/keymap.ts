import { reportActionError } from '../../store/errors';
import type { AppStoreApi } from '../../store/store';
import { closeTopModal, isModalOpen } from '../../ui/dialogRegistry';
import { ACTIONS } from '../actions/registry';
import type { ActionId } from '../actions/types';
import { actionAvailability, availabilityInput } from '../availability';
import { TOOLS } from '../tools/registry';
import { runCaptures } from './capture';
import { shortcutOverlayStore } from './overlayStore';
import { SHORTCUTS, type Shortcut } from './shortcuts';
import { toolContextFor } from './toolContext';

const REPEATABLE_ACTIONS: ReadonlySet<string> = new Set(['nudge', 'undo', 'redo']);

export type KeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export const isMacPlatform = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

interface Binding {
  shortcut: Shortcut;
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

function parse(shortcut: Shortcut): Binding {
  const parts = shortcut.keys.split('+');
  const key = parts[parts.length - 1] ?? '';
  const flags = parts.slice(0, -1);
  return { shortcut, key, mod: flags.includes('Mod'), shift: flags.includes('Shift'), alt: flags.includes('Alt') };
}

const BINDINGS: readonly Binding[] = SHORTCUTS.map(parse);

/** Shift distinguishes letters, digits and arrows (R vs Shift+R); symbols such as `?` already imply it. */
const shiftDistinguishes = (key: string): boolean => /^[a-z0-9]$/i.test(key) || key.startsWith('Arrow');

/** The shortcut an event triggers, per the notation documented in `shortcuts.ts`. Mod = Meta on macOS, Ctrl elsewhere. */
export function matchShortcut(e: KeyEventLike, mac: boolean = isMacPlatform()): Shortcut | null {
  const modPressed = mac ? e.metaKey : e.ctrlKey;
  const otherPressed = mac ? e.ctrlKey : e.metaKey;
  if (otherPressed) return null;
  for (const b of BINDINGS) {
    if (b.mod !== modPressed || b.alt !== e.altKey) continue;
    if (b.shift ? !e.shiftKey : shiftDistinguishes(b.key) && e.shiftKey) continue;
    const same = b.key.length === 1 ? e.key.toLowerCase() === b.key.toLowerCase() : e.key === b.key;
    if (same) return b.shortcut;
  }
  return null;
}

/** Text fields keep their keys (R-14 area; plan §5.3 "ignored while a text input has focus"). */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** While a gesture runs these are ignored (A§7.3); R / Shift+R are left to the gesture controller. */
const IGNORED_DURING_GESTURE: ReadonlySet<ActionId> = new Set([
  'undo',
  'redo',
  'deleteSelection',
  'duplicate',
  'nudge',
  'toggleLock',
  'flipSwing',
  'flipHinge',
]);

function ignoredDuringGesture(action: ActionId, gestureKind: string): boolean {
  if (IGNORED_DURING_GESTURE.has(action)) return true;
  const rotates = action === 'rotateCw' || action === 'rotateCcw';
  return rotates && gestureKind !== 'item-drag';
}

/**
 * One `keydown` listener (plus `keyup`/`blur` for the held modifiers) on `target`. Order (A§7.5): ignore text
 * fields (Esc blurs); the open shortcut overlay; open modal dialogs; the capture stack; the active tool's `onKeyDown`; the shortcut
 * table, gated by availability. Returns the function that removes the listeners.
 */
export function installKeyboard(
  store: AppStoreApi,
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
  mac: boolean = isMacPlatform(),
): () => void {
  const toast = (text: string): void => {
    if (!store.getState().toasts.some((t) => t.text === text)) store.getState().pushToast({ kind: 'info', text });
  };

  const runShortcut = (e: KeyboardEvent): void => {
    const shortcut = matchShortcut(e, mac);
    if (!shortcut) return;
    const s = store.getState();
    e.preventDefault();
    // Holding a key must not repeat destructive or creating actions (Mod+D, R, Delete…); only nudges and undo/redo repeat.
    if (e.repeat && !REPEATABLE_ACTIONS.has(shortcut.action)) return;
    if (s.gesture && ignoredDuringGesture(shortcut.action, s.gesture.kind)) return;
    const availability = actionAvailability(availabilityInput(s), shortcut.action);
    if (!availability.enabled) {
      if (availability.reason) toast(availability.reason);
      return;
    }
    try {
      ACTIONS[shortcut.action].run({ store }, shortcut.args);
    } catch (err) {
      reportActionError(store, err);
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isEditableTarget(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    store.getState().setModifiers({ alt: e.altKey, shift: e.shiftKey, ...(e.key === ' ' ? { space: true } : {}) });
    if (shortcutOverlayStore.getState().open && e.key !== '?') {
      if (e.key === 'Escape') shortcutOverlayStore.getState().setOpen(false);
      e.preventDefault();
      return;
    }
    if (isModalOpen()) {
      // A modal dialog owns the keyboard: nothing acts on the page behind it; Esc closes the topmost one.
      if (e.key === 'Escape') {
        closeTopModal();
        e.preventDefault();
      }
      return;
    }
    if (runCaptures(e)) {
      e.preventDefault();
      return;
    }
    if (e.key === ' ') e.preventDefault(); // Space-hold pans; never scroll the page
    const tool = TOOLS[store.getState().tool];
    if (tool.onKeyDown?.(e, toolContextFor(store))) {
      e.preventDefault();
      return;
    }
    runShortcut(e);
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    store.getState().setModifiers({ alt: e.altKey, shift: e.shiftKey, ...(e.key === ' ' ? { space: false } : {}) });
  };
  const onBlur = (): void => store.getState().setModifiers({ alt: false, shift: false, space: false });

  target.addEventListener('keydown', onKeyDown as EventListener);
  target.addEventListener('keyup', onKeyUp as EventListener);
  target.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('keydown', onKeyDown as EventListener);
    target.removeEventListener('keyup', onKeyUp as EventListener);
    target.removeEventListener('blur', onBlur);
  };
}
