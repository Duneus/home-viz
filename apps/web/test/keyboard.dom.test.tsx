// @vitest-environment jsdom

import { DomainError } from '@hvm/domain';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIONS } from '../src/editor/actions/registry';
import { pushCapture } from '../src/editor/keyboard/capture';
import { installKeyboard, matchShortcut } from '../src/editor/keyboard/keymap';
import { shortcutOverlayStore } from '../src/editor/keyboard/overlayStore';
import { ShortcutOverlay, shortcutRows } from '../src/editor/keyboard/ShortcutOverlay';
import { SHORTCUTS } from '../src/editor/keyboard/shortcuts';
import { TOOLS } from '../src/editor/tools/registry';
import { globalStore } from '../src/store/globalStore';
import type { AppStoreApi } from '../src/store/store';
import { Dialog } from '../src/ui/Dialog';
import { makeStore, setCalibration, setPose } from './support/stubOps';

type Hooks = { cancel?: () => boolean; onKeyDown?: (e: KeyboardEvent) => boolean };

const ev = (key: string, init: KeyboardEventInit = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...init,
});

describe('matchShortcut', () => {
  it('every table entry matches the event that its notation describes, on both platforms', () => {
    for (const mac of [true, false]) {
      for (const s of SHORTCUTS) {
        const parts = s.keys.split('+');
        const key = parts[parts.length - 1] ?? '';
        const e = ev(parts.includes('Shift') && key.length === 1 ? key.toUpperCase() : key, {
          shiftKey: parts.includes('Shift') || key === '?',
          altKey: parts.includes('Alt'),
          metaKey: mac && parts.includes('Mod'),
          ctrlKey: !mac && parts.includes('Mod'),
        });
        expect(matchShortcut(e, mac), `${s.keys} (${mac ? 'mac' : 'other'})`).toBe(s);
      }
    }
  });

  it('distinguishes modifiers', () => {
    expect(matchShortcut(ev('r'), false)?.action).toBe('rotateCw');
    expect(matchShortcut(ev('R', { shiftKey: true }), false)?.action).toBe('rotateCcw');
    expect(matchShortcut(ev('z', { ctrlKey: true }), false)?.action).toBe('undo');
    expect(matchShortcut(ev('Z', { ctrlKey: true, shiftKey: true }), false)?.action).toBe('redo');
    expect(matchShortcut(ev('z', { metaKey: true }), false)).toBeNull(); // Meta is not Mod off macOS
    expect(matchShortcut(ev('z', { ctrlKey: true }), true)).toBeNull(); // Ctrl is not Mod on macOS
    expect(matchShortcut(ev('z'), false)).toBeNull();
    expect(matchShortcut(ev('w', { altKey: true }), false)).toBeNull();
    expect(matchShortcut(ev('ArrowLeft'), false)?.args?.stepCm).toBe(1);
    expect(matchShortcut(ev('ArrowLeft', { shiftKey: true }), false)?.args?.stepCm).toBe(10);
    expect(matchShortcut(ev('1', { shiftKey: true }), false)).toBeNull();
    expect(matchShortcut(ev('q'), false)).toBeNull();
  });
});

describe('keyboard dispatcher', () => {
  let store: AppStoreApi;
  let dispose: () => void;
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = window) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    });
  const release = (key: string, init: KeyboardEventInit = {}) =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, ...init }));
    });

  beforeEach(() => {
    store = makeStore();
    store.getState().setStep('setup');
    store.getState().execute('cal', setCalibration(200));
    store.getState().setStep('setup');
    dispose = installKeyboard(store, window, false);
    shortcutOverlayStore.getState().setOpen(false);
  });
  afterEach(() => {
    dispose();
    vi.restoreAllMocks();
  });

  it('Mod+Z / Mod+Shift+Z undo and redo', () => {
    store.getState().execute('move', setPose('p1', 5, 5));
    press('z', { ctrlKey: true });
    expect(store.getState().doc.placements.p1?.xCm).toBe(100);
    press('Z', { ctrlKey: true, shiftKey: true });
    expect(store.getState().doc.placements.p1?.xCm).toBe(5);
  });

  it('auto-repeat only repeats nudges and undo/redo, never other shortcuts', () => {
    press('w', { repeat: true });
    expect(store.getState().tool).toBe('select');
    press('w');
    expect(store.getState().tool).toBe('wall');
    const run = vi.spyOn(ACTIONS.undo, 'run');
    press('z', { ctrlKey: true, repeat: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('switches tools, and explains a disabled one with a single toast', () => {
    press('w');
    expect(store.getState().tool).toBe('wall');
    store.getState().setStep('furnish');
    expect(store.getState().tool).toBe('select');
    press('w');
    press('w');
    expect(store.getState().tool).toBe('select');
    expect(store.getState().toasts.map((t) => t.text)).toEqual(['Available in Plan setup']);
  });

  it('Esc: cancels a gesture, then the tool, then the selection, then returns to Select', () => {
    store.getState().setTool('wall');
    store.getState().setSelection({ kind: 'structure', wallIds: ['w1'], openingIds: [] });
    store.getState().beginGesture({ kind: 'wall-endpoint', label: 'm', subjectIds: ['w1'] });
    const cancel = vi.fn(() => true);
    (TOOLS.wall as Hooks).cancel = cancel;
    press('Escape');
    expect(store.getState().gesture).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
    press('Escape');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(store.getState().selection.kind).toBe('structure');
    cancel.mockReturnValue(false);
    press('Escape');
    expect(store.getState().selection.kind).toBe('none');
    expect(store.getState().tool).toBe('wall');
    press('Escape');
    expect(store.getState().tool).toBe('select');
    delete (TOOLS.wall as Hooks).cancel;
  });

  it('ignores keys while a text field has focus, except Esc which blurs it', () => {
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    press('w', {}, input);
    expect(store.getState().tool).toBe('select');
    press('Escape', {}, input);
    expect(document.activeElement).not.toBe(input);
    input.remove();
  });

  describe('with a modal dialog open', () => {
    const openDialog = (onClose: () => void, dismissible = true) =>
      render(
        <Dialog open onClose={onClose} title="Custom box" dismissible={dismissible}>
          <button type="button">A swatch</button>
        </Dialog>,
      );

    it('ignores Delete, Undo, R, view and help keys, leaving the document and selection alone', () => {
      store.getState().setStep('furnish');
      store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
      store.getState().execute('move', setPose('p1', 5, 5));
      const viewMode = store.getState().view.viewMode;
      const dialog = openDialog(() => {});
      const swatch = screen.getByText('A swatch');
      swatch.focus();
      press('Delete', {}, swatch);
      press('Backspace', {}, swatch);
      press('z', { ctrlKey: true }, swatch);
      press('r', {}, swatch);
      press('3', {}, swatch);
      press('?', { shiftKey: true }, swatch);
      expect(store.getState().doc.placements.p1?.xCm).toBe(5);
      expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
      expect(store.getState().view.viewMode).toBe(viewMode);
      expect(shortcutOverlayStore.getState().open).toBe(false);
      dialog.unmount();
      press('Delete');
      expect(store.getState().doc.placements.p1).toBeUndefined();
    });

    it('Esc closes the topmost dialog from a button or the body, and does not clear the selection', () => {
      store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
      const onClose = vi.fn();
      const { unmount } = openDialog(onClose);
      const swatch = screen.getByText('A swatch');
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => {
        swatch.dispatchEvent(e);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(true); // the native cancel must not fire a second close
      press('Escape'); // focus on the body
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
      unmount();
      press('Escape');
      expect(store.getState().selection.kind).toBe('none');
    });

    it('closes only the topmost of two stacked dialogs, and not at all when it is not dismissible', () => {
      const outer = vi.fn();
      const inner = vi.fn();
      const a = openDialog(outer);
      const b = render(
        <Dialog open onClose={inner} title="Inner">
          <p>x</p>
        </Dialog>,
      );
      press('Escape');
      expect([outer.mock.calls.length, inner.mock.calls.length]).toEqual([0, 1]);
      b.unmount();
      press('Escape');
      expect(outer).toHaveBeenCalledTimes(1);
      a.unmount();
      const locked = vi.fn();
      openDialog(locked, false);
      press('Escape');
      expect(locked).not.toHaveBeenCalled();
    });
  });

  it('offers keys to the capture stack first; a handler returning false lets the key through', () => {
    const seen: string[] = [];
    const off = pushCapture((e) => {
      seen.push(e.key);
      return /^[0-9]$/.test(e.key) || e.key === 'Backspace' || e.key === 'Enter';
    });
    press('2');
    expect(store.getState().view.viewMode).toBe('2d'); // consumed by the wall-chain length entry, not "Split view"
    press('w');
    expect(store.getState().tool).toBe('wall');
    expect(seen).toEqual(['2', 'w']);
    off();
    press('2');
    expect(store.getState().view.viewMode).toBe('split');
  });

  it('walk mode style capture swallows everything except Esc', () => {
    const off = pushCapture((e) => e.key !== 'Escape');
    press('w');
    expect(store.getState().tool).toBe('select');
    store.getState().setTool('measure');
    press('Escape');
    expect(store.getState().tool).toBe('select');
    off();
  });

  it('gives the active tool the key before the shortcut table', () => {
    (TOOLS.select as Hooks).onKeyDown = (e) => e.key === 'w';
    press('w');
    expect(store.getState().tool).toBe('select');
    press('m');
    expect(store.getState().tool).toBe('measure');
    delete (TOOLS.select as Hooks).onKeyDown;
  });

  it('ignores document-mutating shortcuts during a gesture, but not Esc', () => {
    const run = vi.spyOn(ACTIONS.duplicate, 'run');
    store.getState().execute('move', setPose('p1', 5, 5));
    store.getState().beginGesture({ kind: 'wall-endpoint', label: 'm', subjectIds: ['w1'] });
    press('z', { ctrlKey: true });
    press('d', { ctrlKey: true });
    press('r');
    expect(store.getState().doc.placements.p1?.xCm).toBe(5);
    expect(run).not.toHaveBeenCalled();
    expect(store.getState().gesture).not.toBeNull();
    press('Escape');
    expect(store.getState().gesture).toBeNull();
  });

  it('shows a toast for a DomainError thrown by an action and keeps the dispatcher alive', () => {
    vi.spyOn(ACTIONS.undo, 'run').mockImplementation(() => {
      throw new DomainError('LAST_LAYOUT');
    });
    press('z', { ctrlKey: true });
    expect(store.getState().toasts[0]).toMatchObject({ kind: 'error', text: 'A project needs at least one layout' });
    press('3');
    expect(store.getState().view.viewMode).toBe('3d');
  });

  it('tracks Space, Alt and Shift as held modifiers and resets them on blur', () => {
    press(' ');
    press('Shift', { shiftKey: true });
    press('Alt', { altKey: true, shiftKey: true });
    expect(store.getState().modifiers).toEqual({ alt: true, shift: true, space: true });
    release(' ', { altKey: true, shiftKey: true });
    expect(store.getState().modifiers.space).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(store.getState().modifiers).toEqual({ alt: false, shift: false, space: false });
  });

  it('prevents the default of handled keys only', () => {
    const handled = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
    const unhandled = new KeyboardEvent('keydown', { key: 'q', cancelable: true });
    act(() => {
      window.dispatchEvent(handled);
      window.dispatchEvent(unhandled);
    });
    expect(handled.defaultPrevented).toBe(true);
    expect(unhandled.defaultPrevented).toBe(false);
  });

  it('G toggles the grid setting; 1/2/3 and F drive the view', () => {
    const before = globalStore.getState().settings.grid;
    press('g');
    expect(globalStore.getState().settings.grid).toBe(!before);
    press('g');
    store.getState().setCamera2D({ cx: 1, cy: 1, zoom: 2 });
    press('f');
    expect(store.getState().view.camera2D).toBeNull();
    press('2');
    expect(store.getState().view.viewMode).toBe('split');
  });

  it('stops listening after dispose', () => {
    dispose();
    press('w');
    expect(store.getState().tool).toBe('select');
    dispose = installKeyboard(store, window, false);
  });
});

describe('ShortcutOverlay', () => {
  beforeEach(() => shortcutOverlayStore.getState().setOpen(false));

  it('renders nothing until opened by "?", lists every action from the table and closes on Esc', () => {
    const store = makeStore();
    const off = installKeyboard(store, window, false);
    render(<ShortcutOverlay />);
    expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
    fireEvent.keyDown(window, { key: '?', shiftKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    for (const s of SHORTCUTS) expect(dialog.textContent).toContain(s.label);
    for (const text of ['Space (hold)', 'Alt (hold)', 'Disable snapping']) expect(dialog.textContent).toContain(text);
    fireEvent.keyDown(window, { key: 'w' }); // modal: other keys do nothing
    expect(store.getState().tool).toBe('select');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
    fireEvent.keyDown(window, { key: '?', shiftKey: true });
    fireEvent.keyDown(window, { key: '?', shiftKey: true });
    expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
    off();
  });

  it('closes from its button and by clicking outside', () => {
    render(<ShortcutOverlay />);
    act(() => shortcutOverlayStore.getState().setOpen(true));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
    act(() => shortcutOverlayStore.getState().setOpen(true));
    fireEvent.click(screen.getByRole('button', { name: 'Close keyboard shortcuts' }));
    expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
  });

  it('shows platform key names and merges Delete/Backspace and the arrows', () => {
    const text = (mac: boolean) =>
      shortcutRows(mac)
        .flatMap((g) => g.rows.map((r) => `${r.label}: ${r.keys.join(' ')}`))
        .join('\n');
    expect(text(false)).toContain('Undo: Ctrl+Z');
    expect(text(true)).toContain('Undo: ⌘Z');
    expect(text(true)).toContain('Redo: ⌘⇧Z');
    expect(text(false)).toContain('Delete selection: Delete Backspace');
    expect(text(false)).toContain('Nudge 1 cm: ←↑↓→');
    expect(text(false)).toContain('Nudge 10 cm: Shift+←↑↓→');
  });
});
