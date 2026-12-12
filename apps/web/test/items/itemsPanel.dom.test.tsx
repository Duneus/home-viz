// @vitest-environment jsdom
import type { ItemSpec } from '@hvm/domain';
import type { LibraryItemDto } from '@hvm/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ITEM_DRAG_MIME } from '../../src/editor/actions/itemSpecs';
import { CustomBoxDialog } from '../../src/panels/items/CustomBoxDialog';
import { ItemsPanel } from '../../src/panels/items/ItemsPanel';
import { itemsPanelStore } from '../../src/panels/items/itemsPanelStore';
import { LibraryPanel } from '../../src/panels/library/LibraryPanel';
import { libraryStore } from '../../src/panels/library/libraryStore';
import { type AppStoreApi, AppStoreProvider } from '../../src/store/store';
import { clearToasts } from '../../src/ui/toastStore';
import { makeStore } from '../support/stubOps';

const api = vi.hoisted(() => ({
  listLibrary: vi.fn(),
  createLibraryItem: vi.fn(),
  patchLibraryItem: vi.fn(),
  deleteLibraryItem: vi.fn(),
  libraryItemUsage: vi.fn(),
  getModels: vi.fn(),
}));
vi.mock('../../src/api/endpoints', () => api);

const SPEC: ItemSpec = {
  name: 'Reading chair',
  kind: 'box',
  catalogType: null,
  modelAssetId: null,
  widthCm: 70,
  depthCm: 80,
  heightCm: 95,
  elevationCm: 0,
  color: '#8fae8b',
  collides: true,
  notes: '',
};
const libItem = (over: Partial<LibraryItemDto> = {}): LibraryItemDto => ({
  ...SPEC,
  id: 'lib-1',
  createdAt: '2026-02-01T10:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
  thumbnailUrl: null,
  ...over,
});

function setup(step: 'setup' | 'furnish' = 'furnish') {
  const store = makeStore();
  store.getState().setStep(step);
  const view = render(
    <AppStoreProvider store={store}>
      <ItemsPanel />
      <LibraryPanel />
    </AppStoreProvider>,
  );
  return { store, ...view };
}
const layoutItems = (store: AppStoreApi) =>
  Object.values(store.getState().doc.placements).filter((p) => p.layoutId === 'layout-1');

beforeEach(() => {
  api.listLibrary.mockResolvedValue([]);
  itemsPanelStore.setState({ open: true, tab: 'catalog', query: '', boxDialogOpen: false });
  libraryStore.setState({ items: [], status: 'idle', editing: null, deleting: null });
});
afterEach(() => {
  vi.clearAllMocks();
  clearToasts();
});

describe('ItemsPanel: catalog', () => {
  it('exists only on the Furnish step', () => {
    const { store } = setup('setup');
    expect(screen.queryByTestId('items-panel')).toBeNull();
    act(() => store.getState().setStep('furnish'));
    expect(screen.getByTestId('items-panel')).toBeTruthy();
  });

  it('lists the 19 catalog types with their sizes (R-30) and the custom box', () => {
    setup();
    expect(screen.getByTestId('catalog-double-bed').textContent).toContain('160×200×100 cm');
    expect(screen.getByTestId('catalog-rug').textContent).toContain('200×140×1 cm');
    expect(screen.getAllByRole('button', { name: /^Add / })).toHaveLength(19);
    expect(screen.getByTestId('catalog-custom-box')).toBeTruthy();
  });

  it('a click adds the item (one step), selects it, and shows it in the layout list', async () => {
    const { store } = setup();
    const before = store.getState().history.past.length;
    await userEvent.setup().click(screen.getByTestId('catalog-sofa'));
    const sofa = layoutItems(store).find((p) => p.name === 'Sofa');
    expect([sofa?.widthCm, sofa?.depthCm, sofa?.heightCm, sofa?.kind, sofa?.catalogType]).toEqual([
      200,
      90,
      85,
      'catalog',
      'sofa',
    ]);
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: [sofa?.id] });

    await userEvent.setup().click(screen.getByTestId('items-tab-layout'));
    expect(screen.getByRole('button', { name: /Sofa/ })).toBeTruthy();
  });

  it('the search field filters by name', async () => {
    setup();
    await userEvent.setup().type(screen.getByTestId('items-search'), 'bed');
    expect(screen.getAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Add Double bed',
      'Add Single bed',
    ]);
    await userEvent.setup().clear(screen.getByTestId('items-search'));
    await userEvent.setup().type(screen.getByTestId('items-search'), 'zzz');
    expect(screen.getByText(/No catalog item matches/)).toBeTruthy();
  });

  it('a drag carries the whole spec for the drop handlers', () => {
    setup();
    const data: Record<string, string> = {};
    fireEvent.dragStart(screen.getByTestId('catalog-wardrobe'), {
      dataTransfer: { setData: (t: string, v: string) => (data[t] = v), effectAllowed: '' },
    });
    const payload = JSON.parse(data[ITEM_DRAG_MIME] ?? 'null');
    expect(payload.spec).toMatchObject({ name: 'Wardrobe', kind: 'catalog', catalogType: 'wardrobe', widthCm: 100 });
    expect(payload.libraryItemId).toBeNull();
  });

  it('collapses to a strip and back', async () => {
    setup();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Hide items panel' }));
    expect(screen.queryByTestId('items-panel')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show items panel' }));
    expect(screen.getByTestId('items-panel')).toBeTruthy();
  });
});

describe('custom box (R-31)', () => {
  it('adds a box of the typed size, name and colour', async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByTestId('catalog-custom-box'));
    const dialog = screen.getByTestId('custom-box-dialog');
    await user.clear(within(dialog).getByTestId('box-name'));
    await user.type(within(dialog).getByTestId('box-name'), 'Crate');
    for (const [id, v] of [
      ['box-width', '55'],
      ['box-depth', '45'],
      ['box-height', '35'],
    ] as const) {
      const field = within(dialog).getByTestId(id);
      await user.clear(field);
      await user.type(field, `${v}{Enter}`);
    }
    await user.click(within(dialog).getByRole('button', { name: 'Sage' }));
    await user.click(within(dialog).getByTestId('box-add'));
    expect(screen.queryByTestId('custom-box-dialog')).toBeNull();
    const crate = layoutItems(store).find((p) => p.name === 'Crate');
    expect(crate).toMatchObject({
      kind: 'box',
      catalogType: null,
      widthCm: 55,
      depthCm: 45,
      heightCm: 35,
      color: '#8fae8b',
    });
  });

  it('refuses an empty name and out-of-range sizes', async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByTestId('catalog-custom-box'));
    const dialog = screen.getByTestId('custom-box-dialog');
    await user.clear(within(dialog).getByTestId('box-name'));
    expect((within(dialog).getByTestId('box-add') as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(dialog).getByTestId('box-name'), 'Ok');
    const width = within(dialog).getByTestId('box-width');
    await user.clear(width);
    await user.type(width, '5000{Enter}');
    expect(width.getAttribute('aria-invalid')).toBe('true');
    await user.click(within(dialog).getByTestId('box-add'));
    expect(layoutItems(store).find((p) => p.name === 'Ok')?.widthCm).toBe(100); // the invalid text was never committed
  });

  it('can also save the box to the library', async () => {
    const user = userEvent.setup();
    api.createLibraryItem.mockResolvedValue(libItem({ name: 'Box' }));
    setup();
    await user.click(screen.getByTestId('catalog-custom-box'));
    await user.click(within(screen.getByTestId('custom-box-dialog')).getByTestId('box-keep'));
    await user.click(within(screen.getByTestId('custom-box-dialog')).getByTestId('box-add'));
    await waitFor(() => expect(api.createLibraryItem).toHaveBeenCalledTimes(1));
    expect(api.createLibraryItem.mock.calls[0]?.[0]).toMatchObject({ name: 'Box', kind: 'box', widthCm: 100 });
  });
});

describe('library tab (R-34)', () => {
  it('shows the empty hint, then the saved items newest first', async () => {
    setup();
    await userEvent.setup().click(screen.getByTestId('items-tab-library'));
    expect(await screen.findByText('Items you save from a layout appear here.')).toBeTruthy();
    act(() =>
      libraryStore.setState({
        status: 'ready',
        items: [
          libItem({ id: 'a', name: 'Old', createdAt: '2026-01-01T00:00:00.000Z' }),
          libItem({ id: 'b', name: 'New' }),
        ],
      }),
    );
    expect(screen.getAllByRole('button', { name: /^Add (Old|New)/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Add New',
      'Add Old',
    ]);
  });

  it('a click adds a snapshot of the library item and keeps its id as provenance', async () => {
    const { store } = setup();
    api.listLibrary.mockResolvedValue([libItem()]);
    await userEvent.setup().click(screen.getByTestId('items-tab-library'));
    act(() => libraryStore.setState({ status: 'ready', items: [libItem()] }));
    await userEvent.setup().click(await screen.findByTestId('library-item-lib-1'));
    const added = layoutItems(store).find((p) => p.name === 'Reading chair');
    expect(added).toMatchObject({ kind: 'box', widthCm: 70, depthCm: 80, heightCm: 95, libraryItemId: 'lib-1' });
    // Editing the library afterwards never touches the placement.
    act(() => libraryStore.setState({ items: [libItem({ widthCm: 99 })] }));
    expect(store.getState().doc.placements[added?.id ?? '']?.widthCm).toBe(70);
  });

  it('edits a library item through the dialog (PATCH)', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByTestId('items-tab-library'));
    act(() => libraryStore.setState({ status: 'ready', items: [libItem()] }));
    api.patchLibraryItem.mockResolvedValue(libItem({ name: 'Armchair 2', widthCm: 75 }));
    await user.click(screen.getByTestId('library-edit-lib-1'));
    const dialog = screen.getByTestId('library-edit-dialog');
    await user.clear(within(dialog).getByTestId('library-edit-name'));
    await user.type(within(dialog).getByTestId('library-edit-name'), 'Armchair 2');
    const width = within(dialog).getByLabelText('Width');
    await user.clear(width);
    await user.type(width, '75{Enter}');
    await user.click(within(dialog).getByTestId('library-edit-save'));
    await waitFor(() => expect(api.patchLibraryItem).toHaveBeenCalledTimes(1));
    expect(api.patchLibraryItem.mock.calls[0]?.[0]).toBe('lib-1');
    expect(api.patchLibraryItem.mock.calls[0]?.[1]).toMatchObject({ name: 'Armchair 2', widthCm: 75, depthCm: 80 });
    await waitFor(() => expect(screen.queryByTestId('library-edit-dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Add Armchair 2' })).toBeTruthy();
  });

  it('asks before deleting and says how many placements keep their copy', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByTestId('items-tab-library'));
    act(() => libraryStore.setState({ status: 'ready', items: [libItem()] }));
    api.libraryItemUsage.mockResolvedValue({ placements: 3, projects: 2 });
    api.deleteLibraryItem.mockResolvedValue(undefined);
    await user.click(screen.getByTestId('library-delete-lib-1'));
    const dialog = await screen.findByTestId('library-delete-dialog');
    expect(await within(dialog).findByText(/used by 3 items in 2 projects/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteLibraryItem).toHaveBeenCalledWith('lib-1'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add Reading chair' })).toBeNull());
  });

  it('shows a retry when the library cannot be loaded', async () => {
    api.listLibrary.mockRejectedValueOnce(new Error('down'));
    setup();
    await userEvent.setup().click(screen.getByTestId('items-tab-library'));
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    api.listLibrary.mockResolvedValue([libItem()]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Add Reading chair' })).toBeTruthy();
  });
});

describe('CustomBoxDialog on its own', () => {
  it('renders nothing while closed', () => {
    const store = makeStore();
    render(
      <AppStoreProvider store={store}>
        <CustomBoxDialog />
      </AppStoreProvider>,
    );
    expect(screen.queryByTestId('custom-box-dialog')).toBeNull();
  });
});
