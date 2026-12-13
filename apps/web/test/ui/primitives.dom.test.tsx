// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../src/ui/Button';
import { COLOR_PRESETS, ColorField, normalizeHex } from '../../src/ui/ColorField';
import { ConfirmDialog, Dialog } from '../../src/ui/Dialog';
import { Menu } from '../../src/ui/Menu';
import { ToastRegion } from '../../src/ui/Toast';
import { Tooltip } from '../../src/ui/Tooltip';
import { clearToasts, dismissToast, getToasts, showToast } from '../../src/ui/toastStore';

afterEach(() => {
  clearToasts();
  vi.useRealTimers();
});

describe('Dialog', () => {
  it('mounts children only while open and opens modally', () => {
    const { rerender } = render(
      <Dialog open={false} onClose={() => {}} title="T">
        <p>content</p>
      </Dialog>,
    );
    expect(screen.queryByText('content')).toBeNull();
    rerender(
      <Dialog open onClose={() => {}} title="T">
        <p>content</p>
      </Dialog>,
    );
    expect(screen.getByRole('dialog', { name: 'T' })).toBeTruthy();
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('Esc (the native cancel event), the X button and a backdrop click call onClose', async () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="T">
        body
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog');
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true); // React, not the browser, closes it
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('is not dismissible while a request runs', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="T" dismissible={false}>
        body
      </Dialog>,
    );
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('focuses the [data-autofocus] element', () => {
    render(
      <Dialog open onClose={() => {}} title="T">
        <input aria-label="name" data-autofocus="" defaultValue="abc" />
      </Dialog>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText('name'));
  });
});

describe('ConfirmDialog', () => {
  it('focuses Cancel for destructive confirmations and reports errors inline', async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        danger
        title="Delete?"
        message="Really"
        confirmLabel="Delete it"
        error="Disk error"
        onConfirm={onConfirm}
        onClose={() => {}}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert').textContent).toBe('Disk error');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete it' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('disables both buttons while busy', () => {
    render(<ConfirmDialog open busy title="t" message="m" confirmLabel="Go" onConfirm={() => {}} onClose={() => {}} />);
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Toast', () => {
  it('auto-dismisses after 6 s by default and stays when durationMs is null', () => {
    vi.useFakeTimers();
    render(<ToastRegion />);
    act(() => {
      showToast({ message: 'Saved copy', kind: 'success' });
      showToast({ message: 'Sticky', kind: 'error', durationMs: null });
    });
    expect(screen.getByText('Saved copy')).toBeTruthy();
    act(() => vi.advanceTimersByTime(5900));
    expect(screen.getByText('Saved copy')).toBeTruthy();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText('Saved copy')).toBeNull();
    expect(screen.getByText('Sticky')).toBeTruthy();
  });

  it('a toast with the same key replaces the earlier one', () => {
    showToast({ message: 'Not saved - retrying', key: 'save' });
    showToast({ message: 'Not saved - retrying (2)', key: 'save' });
    expect(getToasts().map((t) => t.message)).toEqual(['Not saved - retrying (2)']);
  });

  it('runs the action and dismisses; errors are announced as alerts', async () => {
    const onClick = vi.fn();
    render(<ToastRegion />);
    act(() => {
      showToast({ message: 'Export failed', kind: 'error', action: { label: 'Try again', onClick } });
    });
    const toast = screen.getByRole('alert', { hidden: true });
    expect(toast.textContent).toContain('Export failed');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again', hidden: true }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(getToasts()).toHaveLength(0);
  });

  it('can be dismissed by id', () => {
    const id = showToast({ message: 'x', durationMs: null });
    dismissToast(id);
    expect(getToasts()).toHaveLength(0);
  });
});

describe('Menu', () => {
  const items = (onRename = vi.fn(), onDelete = vi.fn()) => [
    { label: 'Rename', onSelect: onRename },
    { label: 'Locked', onSelect: vi.fn(), disabled: true },
    { label: 'Delete', onSelect: onDelete, danger: true },
  ];

  it('opens on click with the first item focused, navigates with arrows and skips disabled items', async () => {
    const user = userEvent.setup();
    render(<Menu label="Actions" items={items()} />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menu', { name: 'Actions' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Rename' }));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Rename' }));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }));
  });

  it('selecting an item runs it, closes the menu and returns focus to the trigger', async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    render(<Menu label="Actions" items={items(vi.fn(), onDelete)} />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions' }));
  });

  it('Esc and outside clicks close it; Esc does not reach a parent handler', async () => {
    const outer = vi.fn();
    const user = userEvent.setup();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: test wrapper observing key events
      <div onKeyDown={outer}>
        <Menu label="Actions" items={items()} />
        <button type="button">elsewhere</button>
      </div>,
    );
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('exposes aria-haspopup / aria-expanded on the trigger', async () => {
    const user = userEvent.setup();
    render(<Menu label="Actions" items={items()} />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await user.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('Tooltip', () => {
  it('shows the text on focus, links it with aria-describedby and hides on Esc', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip text="Set the scale first">
        <Button>Wall</Button>
      </Tooltip>,
    );
    await user.tab();
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe('Set the scale first');
    expect(screen.getByRole('button', { name: 'Wall' }).getAttribute('aria-describedby')).toBe(tip.id);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('works on a disabled button via hover and renders nothing without text', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Tooltip text="Disabled: set the scale first" delayMs={0}>
        <Button disabled>Wall</Button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Wall' }).parentElement as HTMLElement);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Disabled: set the scale first');
    rerender(
      <Tooltip text={null}>
        <Button disabled>Wall</Button>
      </Tooltip>,
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('ColorField', () => {
  it('has the 12 presets of R-32 and marks the current one', () => {
    expect(COLOR_PRESETS).toHaveLength(12);
    expect(new Set(COLOR_PRESETS.map((p) => p.hex)).size).toBe(12);
    render(<ColorField label="Item colour" value={COLOR_PRESETS[4]?.hex ?? ''} onChange={() => {}} />);
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(12);
  });

  it('commits a clicked preset', async () => {
    const onChange = vi.fn();
    render(<ColorField label="Item colour" value="#ffffff" onChange={onChange} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Terracotta' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('#c4684a');
  });

  it('normalises hex input (short form, case, missing #) and rejects invalid hex', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<ColorField label="Item colour" value="#ffffff" onChange={onChange} />);
    const hex = screen.getByLabelText('Item colour as hex') as HTMLInputElement;
    await user.clear(hex);
    await user.type(hex, 'ABC{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('#aabbcc');

    onChange.mockClear();
    await user.clear(hex);
    await user.type(hex, '#12345{Enter}');
    expect(hex.getAttribute('aria-invalid')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(hex.value).toBe('#ffffff');
    expect(hex.getAttribute('aria-invalid')).toBeNull();
  });

  it('normalizeHex', () => {
    expect(normalizeHex('#C8A276')).toBe('#c8a276');
    expect(normalizeHex('fff')).toBe('#ffffff');
    expect(normalizeHex(' #abc ')).toBe('#aabbcc');
    for (const bad of ['', '#', '#12', '#12345', '#1234567', '#ggg', 'red']) expect(normalizeHex(bad)).toBeNull();
  });
});
