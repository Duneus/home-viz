// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WarningsPanel } from '../../src/panels/warnings/WarningsPanel';
import { warningEntries } from '../../src/panels/warnings/warningList';
import { warningsPanelStore } from '../../src/panels/warnings/warningsPanelStore';
import { selectWarnings } from '../../src/store/selectors';
import { type AppStoreApi, AppStoreProvider } from '../../src/store/store';
import { WarningCountSlot } from '../../src/workspace/slots/warningCount';
import { addPlacement, L1, makeStore, placement, setPose } from '../support/stubOps';

let store: AppStoreApi;
beforeEach(() => {
  store = makeStore();
  warningsPanelStore.setState({ open: true, reveal: 0 });
});
afterEach(cleanup);

const mount = () =>
  render(
    <AppStoreProvider store={store}>
      <WarningsPanel />
      <WarningCountSlot />
    </AppStoreProvider>,
  );

describe('warningEntries', () => {
  it('lists an item-item pair once, then the wall warning, in item order', () => {
    store.getState().execute('Overlap', setPose('p2', 130, 100));
    store.getState().execute('Wall', addPlacement(placement('p4', L1, 230, 20, 2)));
    const entries = warningEntries(selectWarnings(store.getState()), store.getState().doc.placements);
    expect(entries.map((e) => e.text)).toEqual(['Box p1 overlaps Box p2 by 50 cm', 'Box p4 overlaps a wall by 6 cm']);
    expect(entries.map((e) => e.placementId)).toEqual(['p1', 'p4']);
  });
});

describe('WarningsPanel and the status bar count (R-50)', () => {
  it('says "No warnings" and shows 0 when nothing collides', () => {
    mount();
    expect(screen.getByTestId('warnings-count').textContent).toBe('0');
    expect(screen.getByTestId('status-warnings').textContent).toBe('No warnings');
    expect(screen.queryAllByTestId('warning-row')).toHaveLength(0);
  });

  it('lists each warning and counts them; the count follows live changes', () => {
    mount();
    act(() => {
      store.getState().execute('Overlap', setPose('p2', 130, 100));
    });
    expect(screen.getAllByTestId('warning-row').map((r) => r.textContent)).toEqual(['Box p1 overlaps Box p2 by 50 cm']);
    expect(screen.getByTestId('status-warnings').textContent).toBe('1 warning');
    expect(screen.getByTestId('status-warnings').getAttribute('data-count')).toBe('1');
  });

  it('a click selects the item and pans the camera to it, keeping the zoom', async () => {
    store.getState().setCamera2D({ cx: 10, cy: 10, zoom: 2 });
    store.getState().execute('Overlap', setPose('p2', 130, 100));
    mount();
    await userEvent.click(screen.getByTestId('warning-row'));
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(store.getState().view.camera2D).toEqual({ cx: 100, cy: 100, zoom: 2 });
  });

  it('collapses, and the status bar count opens it again', async () => {
    store.getState().execute('Overlap', setPose('p2', 130, 100));
    mount();
    await userEvent.click(screen.getByTestId('warnings-toggle'));
    expect(screen.queryAllByTestId('warning-row')).toHaveLength(0);
    await userEvent.click(screen.getByTestId('status-warnings'));
    expect(screen.getAllByTestId('warning-row')).toHaveLength(1);
  });

  it('is absent in Plan setup', () => {
    store.getState().setStep('setup');
    mount();
    expect(screen.queryByTestId('warnings-panel')).toBeNull();
    expect(screen.queryByTestId('status-warnings')).toBeNull();
  });
});
