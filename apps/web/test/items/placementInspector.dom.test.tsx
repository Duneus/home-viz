// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlacementInspector } from '../../src/panels/inspector/PlacementInspector';
import { libraryStore } from '../../src/panels/library/libraryStore';
import { type AppStoreApi, AppStoreProvider } from '../../src/store/store';
import { clearToasts, getToasts } from '../../src/ui/toastStore';
import { baseDoc, makeStore } from '../support/stubOps';

const api = vi.hoisted(() => ({
  createLibraryItem: vi.fn(),
  listLibrary: vi.fn(),
  patchLibraryItem: vi.fn(),
  deleteLibraryItem: vi.fn(),
  libraryItemUsage: vi.fn(),
  getModels: vi.fn(),
}));
vi.mock('../../src/api/endpoints', () => api);

function setup(ids: string[] = ['p1'], tweak?: (doc: ReturnType<typeof baseDoc>) => void) {
  const doc = baseDoc();
  tweak?.(doc);
  const store = makeStore(doc);
  store.getState().setSelection({ kind: 'items', placementIds: ids });
  render(
    <AppStoreProvider store={store}>
      <PlacementInspector />
    </AppStoreProvider>,
  );
  return store;
}
const p = (store: AppStoreApi, id = 'p1') => store.getState().doc.placements[id];
const type = async (testId: string, text: string) => {
  const field = screen.getByTestId(testId);
  const user = userEvent.setup();
  await user.clear(field);
  await user.type(field, `${text}{Enter}`);
};

afterEach(() => {
  vi.clearAllMocks();
  clearToasts();
  libraryStore.setState({ items: [], status: 'idle', editing: null, deleting: null });
});

describe('PlacementInspector (R-32)', () => {
  it('shows the placement', () => {
    setup();
    expect((screen.getByTestId('placement-name') as HTMLInputElement).value).toBe('Box p1');
    expect((screen.getByTestId('placement-width') as HTMLInputElement).value).toBe('80');
    expect((screen.getByTestId('placement-depth') as HTMLInputElement).value).toBe('60');
    expect((screen.getByTestId('placement-height') as HTMLInputElement).value).toBe('50');
    expect((screen.getByTestId('placement-x') as HTMLInputElement).value).toBe('100');
    expect((screen.getByTestId('placement-rotation') as HTMLInputElement).value).toBe('0');
    expect(screen.getByText('Custom box')).toBeTruthy();
  });

  it('renames, as one undoable step; an empty name is red and never committed; Esc reverts', async () => {
    const store = setup();
    await type('placement-name', 'Crate');
    expect(p(store)?.name).toBe('Crate');
    const steps = store.getState().history.past.length;

    const name = screen.getByTestId('placement-name');
    const user = userEvent.setup();
    await user.clear(name);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    await user.keyboard('{Enter}');
    expect(p(store)?.name).toBe('Crate');
    await user.keyboard('{Escape}');
    expect((name as HTMLInputElement).value).toBe('Crate');
    expect(store.getState().history.past.length).toBe(steps);

    store.getState().undo();
    expect(p(store)?.name).toBe('Box p1');
  });

  it('resizes each dimension on its own when proportions are not locked', async () => {
    const store = setup();
    await type('placement-width', '120');
    expect([p(store)?.widthCm, p(store)?.depthCm, p(store)?.heightCm]).toEqual([120, 60, 50]);
    await type('placement-height', '1.5m');
    expect(p(store)?.heightCm).toBe(150);
  });

  it('keeps proportions when locked: one value drives all three', async () => {
    const store = setup();
    await userEvent.setup().click(screen.getByTestId('placement-lock-proportions'));
    expect(p(store)?.lockProportions).toBe(true);
    await type('placement-width', '160');
    expect([p(store)?.widthCm, p(store)?.depthCm, p(store)?.heightCm]).toEqual([160, 120, 100]);
    await type('placement-height', '50');
    expect([p(store)?.widthCm, p(store)?.depthCm, p(store)?.heightCm]).toEqual([80, 60, 50]);
  });

  it('refuses sizes outside the R-32 ranges', async () => {
    const store = setup();
    await type('placement-width', '3000');
    expect(screen.getByTestId('placement-width').getAttribute('aria-invalid')).toBe('true');
    await type('placement-height', '0');
    expect(screen.getByTestId('placement-height').getAttribute('aria-invalid')).toBe('true');
    expect([p(store)?.widthCm, p(store)?.heightCm]).toEqual([80, 50]);
  });

  it('edits elevation, position and angle (any angle, normalised)', async () => {
    const store = setup();
    await type('placement-elevation', '120');
    await type('placement-x', '250');
    await type('placement-y', '-30');
    await type('placement-rotation', '-45');
    expect(p(store)).toMatchObject({ elevationCm: 120, xCm: 250, yCm: -30, rotationDeg: 315 });
    await type('placement-elevation', '301');
    expect(p(store)?.elevationCm).toBe(120);
  });

  it('changes the colour and the collision flag', async () => {
    const store = setup();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Terracotta' }));
    expect(p(store)?.color).toBe('#c4684a');
    await userEvent.setup().click(screen.getByTestId('placement-collides'));
    expect(p(store)?.collides).toBe(false);
  });

  it('a typing burst in one field is a single history step', async () => {
    const store = setup();
    const before = store.getState().history.past.length;
    const user = userEvent.setup();
    const width = screen.getByTestId('placement-width');
    await user.click(width);
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(p(store)?.widthCm).toBe(83);
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('Lock disables position and angle; the lock button toggles through the L action', async () => {
    const store = setup();
    await userEvent.setup().click(screen.getByTestId('placement-locked'));
    expect(p(store)?.locked).toBe(true);
    expect(screen.getByTestId('placement-x').matches(':disabled')).toBe(true); // via the disabled fieldset
    expect(screen.getByTestId('placement-rotation').matches(':disabled')).toBe(true);
    expect(screen.getByTestId('placement-width').matches(':disabled')).toBe(false);
    await userEvent.setup().click(screen.getByTestId('placement-locked'));
    expect(p(store)?.locked).toBe(false);
  });

  it('duplicate and delete buttons run the keyboard actions', async () => {
    const store = setup();
    await userEvent.setup().click(screen.getByTestId('placement-duplicate'));
    expect(Object.values(store.getState().doc.placements).filter((q) => q.layoutId === 'layout-1')).toHaveLength(3);
    await userEvent.setup().click(screen.getByTestId('placement-delete'));
    expect(Object.values(store.getState().doc.placements).filter((q) => q.layoutId === 'layout-1')).toHaveLength(2);
  });

  it('follows the selection live', () => {
    const store = setup();
    act(() => store.getState().setSelection({ kind: 'items', placementIds: ['p2'] }));
    expect((screen.getByTestId('placement-name') as HTMLInputElement).value).toBe('Box p2');
  });
});

describe('Save to library (R-34)', () => {
  it('sends the spec of the placement, nothing else, and shows it in the library list', async () => {
    api.createLibraryItem.mockImplementation(async (spec) => ({
      ...spec,
      id: 'new-1',
      createdAt: 'x',
      updatedAt: 'x',
      thumbnailUrl: null,
    }));
    setup();
    await userEvent.setup().click(screen.getByTestId('placement-save-library'));
    await waitFor(() => expect(api.createLibraryItem).toHaveBeenCalledTimes(1));
    expect(api.createLibraryItem.mock.calls[0]?.[0]).toEqual({
      name: 'Box p1',
      kind: 'box',
      catalogType: null,
      modelAssetId: null,
      widthCm: 80,
      depthCm: 60,
      heightCm: 50,
      elevationCm: 0,
      color: '#aabbcc',
      collides: true,
      notes: '',
    });
    await waitFor(() => expect(libraryStore.getState().items.map((i) => i.id)).toEqual(['new-1']));
    expect(getToasts().some((t) => t.message.includes('Saved "Box p1"'))).toBe(true);
  });

  it('works for a model placement and offers lock proportions on', async () => {
    api.createLibraryItem.mockImplementation(async (spec) => ({
      ...spec,
      id: 'new-2',
      createdAt: 'x',
      updatedAt: 'x',
      thumbnailUrl: '/t.png',
    }));
    setup(['p1'], (doc) => {
      const p1 = doc.placements.p1;
      if (p1) Object.assign(p1, { kind: 'model', modelAssetId: 'asset-1', lockProportions: true });
    });
    expect(screen.getByText('3D model')).toBeTruthy();
    expect(screen.getByTestId('placement-lock-proportions').getAttribute('aria-pressed')).toBe('true');
    await userEvent.setup().click(screen.getByTestId('placement-save-library'));
    await waitFor(() => expect(api.createLibraryItem).toHaveBeenCalledTimes(1));
    expect(api.createLibraryItem.mock.calls[0]?.[0]).toMatchObject({
      kind: 'model',
      modelAssetId: 'asset-1',
      catalogType: null,
    });
  });

  it('says so when the server refuses', async () => {
    api.createLibraryItem.mockRejectedValue(new Error('The server answered 500'));
    setup();
    await userEvent.setup().click(screen.getByTestId('placement-save-library'));
    await waitFor(() =>
      expect(getToasts().some((t) => t.kind === 'error' && t.message.includes('Could not save'))).toBe(true),
    );
  });
});

describe('several items selected', () => {
  it('shows the shared actions and colours them all', async () => {
    const store = setup(['p1', 'p2']);
    expect(screen.getByTestId('placement-group-inspector')).toBeTruthy();
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Rose' }));
    expect([p(store, 'p1')?.color, p(store, 'p2')?.color]).toEqual(['#c98a9a', '#c98a9a']);
    await userEvent.setup().click(screen.getByTestId('placement-rotate'));
    expect([p(store, 'p1')?.rotationDeg, p(store, 'p2')?.rotationDeg]).toEqual([90, 90]);
  });
});
