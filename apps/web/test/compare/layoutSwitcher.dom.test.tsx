// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { CompareView } from '../../src/compare/CompareView';
import { layoutUi, removeLayout } from '../../src/editor/actions/layouts';
import { AppStoreProvider } from '../../src/store/store';
import { clearToasts } from '../../src/ui/toastStore';
import { LayoutSwitcher } from '../../src/workspace/LayoutSwitcher';
import { L1, L2, makeStore } from '../support/stubOps';

afterEach(() => {
  clearToasts();
  layoutUi.setState({ renamingId: null });
});

function setup(layoutsOnly = false) {
  const store = makeStore();
  if (layoutsOnly) removeLayout(store, L2);
  render(
    <AppStoreProvider store={store}>
      <LayoutSwitcher />
    </AppStoreProvider>,
  );
  return { store, user: userEvent.setup() };
}

describe('LayoutSwitcher', () => {
  it('shows the active layout and lists every layout with the actions below', async () => {
    const { user } = setup();
    expect(screen.getByTestId('layout-name').textContent).toBe('Layout 1');
    await user.click(screen.getByTestId('layout-switcher'));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Layout 1',
      'Layout 2',
      'New layout',
      'Duplicate layout',
      'Rename layout…',
      'Delete layout',
      'Compare layouts',
    ]);
  });

  it('switching layouts changes the active layout', async () => {
    const { store, user } = setup();
    await user.click(screen.getByTestId('layout-switcher'));
    await user.click(screen.getByRole('menuitem', { name: 'Layout 2' }));
    expect(store.getState().view.activeLayoutId).toBe(L2);
    await waitFor(() => expect(screen.getByTestId('layout-name').textContent).toBe('Layout 2'));
  });

  it('with one layout, Delete and Compare are disabled', async () => {
    const { user } = setup(true);
    await user.click(screen.getByTestId('layout-switcher'));
    expect(screen.getByRole('menuitem', { name: 'Delete layout' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Compare layouts' }).hasAttribute('disabled')).toBe(true);
  });

  it('New layout and Duplicate go through the history and activate the new layout', async () => {
    const { store, user } = setup();
    await user.click(screen.getByTestId('layout-switcher'));
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate layout' }));
    expect(screen.getByTestId('layout-name').textContent).toBe('Layout 1 copy');
    await user.click(screen.getByTestId('layout-switcher'));
    await user.click(screen.getByRole('menuitem', { name: 'New layout' }));
    expect(Object.keys(store.getState().doc.layouts)).toHaveLength(4);
    expect(store.getState().history.past).toHaveLength(2);
  });

  it('Rename opens a dialog, trims, and refuses a name another layout has', async () => {
    const { store, user } = setup();
    await user.click(screen.getByTestId('layout-switcher'));
    await user.click(screen.getByRole('menuitem', { name: 'Rename layout…' }));
    const input = await screen.findByTestId('layout-rename-input');
    await user.clear(input);
    await user.type(input, 'layout 2');
    expect(screen.getByText('Another layout already has this name.')).toBeTruthy();
    expect(screen.getByTestId('layout-rename-save').hasAttribute('disabled')).toBe(true);
    await user.clear(input);
    await user.type(input, '  Living room ');
    await user.click(screen.getByTestId('layout-rename-save'));
    expect(store.getState().doc.layouts[L1]?.name).toBe('Living room');
    await waitFor(() => expect(screen.queryByTestId('layout-rename-dialog')).toBeNull());
  });

  it('Delete removes the active layout and offers Undo in a toast', async () => {
    const { store, user } = setup();
    await user.click(screen.getByTestId('layout-switcher'));
    await user.click(screen.getByRole('menuitem', { name: 'Delete layout' }));
    expect(store.getState().doc.layouts[L1]).toBeUndefined();
    expect(store.getState().toasts.map((t) => [t.text, t.action?.label])).toContainEqual([
      'Deleted layout "Layout 1"',
      'Undo',
    ]);
    act(() => store.getState().undo());
    expect(store.getState().view.activeLayoutId).toBe(L1);
  });
});

describe('CompareView', () => {
  it('says so when one of the layouts is gone, instead of crashing', () => {
    const store = makeStore();
    render(
      <AppStoreProvider store={store}>
        <CompareView layoutIds={[L1, 'deleted']} />
      </AppStoreProvider>,
    );
    expect(screen.getByTestId('compare-missing').textContent).toContain('can no longer be compared');
  });
});
