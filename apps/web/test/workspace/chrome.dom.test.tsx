// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Inspector, inspectorTitle } from '../../src/panels/inspector/Inspector';
import { Toolbar } from '../../src/panels/toolbar/Toolbar';
import { setCursorWorld } from '../../src/plan2d/cursorStore';
import { globalStore } from '../../src/store/globalStore';
import { type AppStoreApi, AppStoreProvider } from '../../src/store/store';
import { clearToasts, getToasts } from '../../src/ui/toastStore';
import { Banners, bannersFor } from '../../src/workspace/Banners';
import { SaveIndicator, saveLabel } from '../../src/workspace/SaveIndicator';
import { clampSplitRatio, SplitPane } from '../../src/workspace/SplitPane';
import { StepTabs } from '../../src/workspace/StepTabs';
import { CursorSlot } from '../../src/workspace/slots/CursorSlot';
import { ScaleSlot, scaleLabel } from '../../src/workspace/slots/ScaleSlot';
import { SnapSlot } from '../../src/workspace/slots/SnapSlot';
import { ZoomSlot } from '../../src/workspace/slots/ZoomSlot';
import { mirrorToasts } from '../../src/workspace/ToastBridge';
import { ViewModeSwitch } from '../../src/workspace/ViewModeSwitch';
import { baseDoc, makeStore } from '../support/stubOps';

const CAL = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 200 };

function setup(ui: ReactNode, opts: { step?: 'setup' | 'furnish'; calibrated?: boolean; plan?: boolean } = {}) {
  const store = makeStore();
  if (opts.calibrated)
    store.getState().execute('Calibrate', (d) => {
      d.calibration = CAL;
    });
  if (opts.plan) store.getState().setPlan({ widthPx: 1000, heightPx: 800 } as never);
  store.getState().setStep(opts.step ?? 'setup');
  const view = render(<AppStoreProvider store={store}>{ui}</AppStoreProvider>);
  return { store, ...view };
}

afterEach(() => {
  clearToasts();
  setCursorWorld(null);
});

describe('Toolbar (R-14)', () => {
  it('offers every tool and Detect walls in Plan setup, and only Select, Pan, Measure in Furnish', () => {
    const { store } = setup(<Toolbar />, { calibrated: true, plan: true });
    const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names()).toEqual(['Select', 'Pan', 'Calibrate', 'Draw wall', 'Door', 'Window', 'Measure', 'Detect walls']);
    act(() => store.getState().setStep('furnish'));
    expect(names()).toEqual(['Select', 'Pan', 'Measure']);
  });

  it('before calibration only Select, Pan and Calibrate work; the others say "Set the scale first"', async () => {
    setup(<Toolbar />, { plan: true });
    const enabled = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-disabled') !== 'true';
    expect(enabled('Select') && enabled('Pan') && enabled('Calibrate')).toBe(true);
    for (const name of ['Draw wall', 'Window', 'Measure', 'Detect walls']) expect(enabled(name)).toBe(false);

    await userEvent.setup().hover(screen.getByRole('button', { name: 'Draw wall' }));
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toContain('Set the scale first');
  });

  it('without a plan the tools say "Import a plan first"', async () => {
    setup(<Toolbar />);
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Calibrate' }));
    expect((await screen.findByRole('tooltip')).textContent).toContain('Import a plan first');
  });

  it('marks the active tool and switches tools by click', async () => {
    const { store } = setup(<Toolbar />, { calibrated: true, plan: true });
    const user = userEvent.setup();
    expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Draw wall' }));
    expect(store.getState().tool).toBe('wall');
    expect(screen.getByRole('button', { name: 'Draw wall' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Pan' }));
    expect(store.getState().tool).toBe('pan');
  });

  it('a click on a disabled tool changes nothing and explains why', async () => {
    const { store } = setup(<Toolbar />, { plan: true });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Draw wall' }));
    expect(store.getState().tool).toBe('select');
    expect(store.getState().toasts.map((t) => t.text)).toEqual(['Set the scale first']);
  });

  it('a button whose work package has not landed yet says so instead of failing silently', async () => {
    const { store } = setup(<Toolbar />, { calibrated: true, plan: true });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Detect walls' }));
    expect(store.getState().toasts.at(-1)?.text).toMatch(/not available yet/);
  });
});

describe('StepTabs (R-27, R-14)', () => {
  it('locks Furnish until the scale is set', async () => {
    const { store } = setup(<StepTabs />, { plan: true });
    const furnish = screen.getByRole('tab', { name: /Furnish/ });
    expect(furnish.getAttribute('aria-disabled')).toBe('true');
    await userEvent.setup().click(furnish);
    expect(store.getState().view.step).toBe('setup');
    expect(store.getState().toasts.at(-1)?.text).toBe('Set the scale first');
  });

  it('switches to Furnish once calibrated, and back', async () => {
    const { store } = setup(<StepTabs />, { plan: true, calibrated: true });
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /Furnish/ }));
    expect(store.getState().view.step).toBe('furnish');
    expect(screen.getByRole('tab', { name: /Furnish/ }).getAttribute('aria-selected')).toBe('true');
    await user.click(screen.getByRole('tab', { name: /Plan setup/ }));
    expect(store.getState().view.step).toBe('setup');
  });

  it('shows the setup checklist (plan, scale, walls)', () => {
    setup(<StepTabs />, { plan: true });
    expect(screen.getByTestId('setup-progress').getAttribute('aria-label')).toBe('Plan done, Scale to do, Walls done');
  });
});

describe('ViewModeSwitch', () => {
  it('reflects and changes the view mode', async () => {
    const { store } = setup(<ViewModeSwitch />);
    const user = userEvent.setup();
    expect(screen.getByRole('button', { name: '2D' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Split' }));
    expect(store.getState().view.viewMode).toBe('split');
    await user.click(screen.getByRole('button', { name: '3D' }));
    expect(store.getState().view.viewMode).toBe('3d');
  });
});

describe('SaveIndicator (R-02)', () => {
  it('has the texts of the spec', () => {
    expect(saveLabel({ status: 'saving', fatal: null })).toBe('Saving…');
    expect(saveLabel({ status: 'saved', fatal: null })).toBe('Saved');
    expect(saveLabel({ status: 'retrying', fatal: null })).toBe('Not saved — retrying');
    expect(saveLabel({ status: 'error', fatal: null })).toBe("Can't save");
    expect(saveLabel({ status: 'error', fatal: 'not-found' })).toBe('Project deleted');
  });

  it('follows the save state', () => {
    const { store } = setup(<SaveIndicator />);
    expect(screen.getByTestId('save-indicator').textContent).toContain('Saved');
    act(() => store.getState().setSaveState({ status: 'retrying' }));
    expect(screen.getByTestId('save-indicator').textContent).toContain('Not saved — retrying');
    expect(screen.getByTestId('save-indicator').getAttribute('data-tone')).toBe('warn');
  });
});

describe('Banners', () => {
  const facts: Parameters<typeof bannersFor>[0] = {
    deleted: false,
    hasPlan: true,
    calibrated: true,
    step: 'setup' as const,
    wallCount: 3,
    layoutEmpty: false,
  };
  const ids = (over: Partial<typeof facts>) => bannersFor({ ...facts, ...over }).map((b) => b.id);

  it('asks for the scale before anything else (R-14)', () => {
    expect(ids({ calibrated: false })).toEqual(['set-scale']);
    expect(ids({})).toEqual([]);
  });
  it('suggests detecting walls on a calibrated plan without walls', () => {
    expect(ids({ wallCount: 0 })).toEqual(['no-walls']);
  });
  it('Furnish: no walls and empty layout hints (R-27)', () => {
    expect(ids({ step: 'furnish', wallCount: 0, layoutEmpty: true })).toEqual(['furnish-no-walls', 'empty-layout']);
    expect(bannersFor({ ...facts, step: 'furnish', wallCount: 0 })[0]?.text).toBe(
      'No walls yet — wall warnings disabled.',
    );
  });
  it('the deleted-project banner comes first', () => {
    expect(ids({ deleted: true, calibrated: false })).toEqual(['deleted', 'set-scale']);
  });

  it('renders the "project no longer exists" banner from save.fatal, with a way out', () => {
    const { store } = setup(<Banners />, { plan: true, calibrated: true });
    expect(screen.queryByTestId('banner-deleted')).toBeNull();
    act(() => store.getState().setSaveState({ status: 'error', fatal: 'not-found' }));
    const banner = screen.getByTestId('banner-deleted');
    expect(banner.textContent).toContain('This project no longer exists');
    expect(banner.querySelector('a')?.getAttribute('href')).toBe('/');
  });

  it('the Calibrate button of the scale banner switches the tool', async () => {
    const { store } = setup(<Banners />, { plan: true });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Calibrate' }));
    expect(store.getState().tool).toBe('calibrate');
  });
});

describe('status bar slots', () => {
  it('scale label', () => {
    expect(scaleLabel(null)).toBe('Scale not set');
    expect(scaleLabel(0.8421)).toBe('1 px = 0.84 cm');
    expect(scaleLabel(2)).toBe('1 px = 2 cm');
  });

  it('cursor in cm (px before calibration), re-rendering without the app store', () => {
    setup(<CursorSlot />);
    expect(screen.getByTestId('status-cursor').textContent).toContain('x –');
    act(() => setCursorWorld({ x: 312.4, y: 147.6 }));
    expect(screen.getByTestId('status-cursor').textContent).toMatch(/x 312 px\s+y 148 px/);
  });

  it('zoom percentage follows the camera', () => {
    const { store } = setup(<ZoomSlot />);
    expect(screen.getByTestId('status-zoom').textContent).toBe('Fit');
    act(() => store.getState().setCamera2D({ cx: 0, cy: 0, zoom: 0.854 }));
    expect(screen.getByTestId('status-zoom').textContent).toBe('85 %');
  });

  it('shows the scale of a calibrated plan', () => {
    setup(<ScaleSlot />, { calibrated: true });
    expect(screen.getByTestId('status-scale').getAttribute('data-calibrated')).toBe('true');
  });

  it('toggles snapping and grid', async () => {
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.5 } });
    setup(<SnapSlot />);
    const user = userEvent.setup();
    await user.click(screen.getByTestId('status-grid'));
    await user.click(screen.getByTestId('status-snap'));
    expect(globalStore.getState().settings).toMatchObject({ snapping: false, grid: true });
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.5 } });
  });
});

describe('SplitPane', () => {
  it('shows both panes and clamps the ratio', () => {
    expect(clampSplitRatio(0)).toBe(0.2);
    expect(clampSplitRatio(1)).toBe(0.8);
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.6 } });
    render(<SplitPane left={<p>left</p>} right={<p>right</p>} />);
    expect(screen.getByText('left')).toBeTruthy();
    expect(screen.getByText('right')).toBeTruthy();
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('60');
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.5 } });
  });

  it('the arrow keys move the divider and persist the ratio in the global settings', async () => {
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.5 } });
    render(<SplitPane left={<p>l</p>} right={<p>r</p>} />);
    const sep = screen.getByRole('separator');
    sep.focus();
    await userEvent.setup().keyboard('{ArrowRight}{ArrowRight}');
    expect(globalStore.getState().settings.splitRatio).toBeCloseTo(0.54);
    globalStore.setState({ settings: { snapping: true, grid: false, splitRatio: 0.5 } });
  });
});

describe('Inspector shell', () => {
  it('titles by selection and renders the registry sections that apply', () => {
    const { store } = setup(<Inspector />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Project');
    expect(document.querySelector('[data-section="project"]')).not.toBeNull();
    act(() => store.getState().setSelection({ kind: 'structure', wallIds: ['w1'], openingIds: ['o1'] }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('2 selected');
    expect(document.querySelector('[data-section="wall"]')).not.toBeNull();
    expect(document.querySelector('[data-section="opening"]')).not.toBeNull();
    expect(document.querySelector('[data-section="project"]')).toBeNull();
    expect(inspectorTitle({ selection: { kind: 'items', placementIds: ['p1'] } })).toBe('Selection');
  });
});

describe('store toast bridge', () => {
  it('shows store toasts honouring ttlMs and removes them when the store does', () => {
    const store: AppStoreApi = makeStore(baseDoc());
    const stop = mirrorToasts(store);
    const id = store.getState().pushToast({ kind: 'warning', text: 'Heads up', ttlMs: 0 });
    store.getState().pushToast({ kind: 'error', text: 'Short', ttlMs: 2500 });
    const shown = getToasts();
    expect(shown.map((t) => [t.message, t.durationMs, t.kind])).toEqual([
      ['Heads up', null, 'info'],
      ['Short', 2500, 'error'],
    ]);
    store.getState().dismissToast(id);
    expect(getToasts().map((t) => t.message)).toEqual(['Short']);
    stop();
    expect(getToasts()).toEqual([]);
  });

  it('shows the persistent save-failure toast with its action', async () => {
    const store = makeStore();
    const stop = mirrorToasts(store);
    let ran = false;
    store.getState().pushToast({
      kind: 'error',
      text: "Changes can't be saved",
      ttlMs: 0,
      action: {
        label: 'Copy diagnostics',
        run: () => {
          ran = true;
        },
      },
    });
    await waitFor(() => expect(getToasts()).toHaveLength(1));
    getToasts()[0]?.action?.onClick();
    expect(ran).toBe(true);
    stop();
  });
});
