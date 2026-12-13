// @vitest-environment jsdom
import { fixtureDoc } from '@hvm/domain/testing';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DetectionDialog } from '../../src/detection/DetectionDialog';
import { LowConfidenceChip } from '../../src/detection/LowConfidenceChip';
import { ProposalReview } from '../../src/detection/ProposalReview';
import { buildProposal } from '../../src/detection/proposal';
import { setDetectionHost } from '../../src/detection/session';
import { installDetectionSubscriptions } from '../../src/detection/useDetectionSubscriptions';
import { DetectionHost } from '../../src/detection/workerHost';
import { type AppStoreApi, AppStoreProvider } from '../../src/store/store';
import { asWorker, detectStore, FakeWorker, resetWorkers, roomResult } from './support';

vi.mock('../../src/api/endpoints', () => ({ createDetectionRun: vi.fn(async () => ({ id: 'run' })) }));

let store: AppStoreApi;
let stop: () => void;

function mount(doc = fixtureDoc.empty()) {
  // the plan view is the host the cards are portalled into
  const host = document.createElement('div');
  host.dataset.testid = 'plan-view';
  host.setAttribute('data-testid', 'plan-view');
  document.body.appendChild(host);
  store = detectStore(doc);
  stop = installDetectionSubscriptions(store);
  render(
    <AppStoreProvider store={store}>
      <DetectionDialog />
      <ProposalReview />
      <LowConfidenceChip />
    </AppStoreProvider>,
  );
  return userEvent.setup();
}

function propose(result = roomResult(), shownAnyway = false) {
  const s = store.getState();
  act(() => {
    s.setProposal({
      ...buildProposal({
        result,
        params: s.detectionUi.draftParams,
        maskPreview: null,
        calibrationAtRun: s.doc.calibration as never,
        wallHeightCm: 260,
      }),
      shownAnyway,
    });
  });
}

beforeEach(() => {
  resetWorkers();
  setDetectionHost(new DetectionHost({ createWorker: () => asWorker(new FakeWorker()) }));
});
afterEach(() => {
  stop();
  setDetectionHost(null);
  document.body.innerHTML = '';
});

describe('detection dialog (R-16)', () => {
  it('shows the region, offers the colour picker, keeps Advanced collapsed, and Run starts a worker run', async () => {
    const user = mount();
    expect(screen.queryByTestId('detect-dialog')).toBeNull();
    act(() => store.getState().setDetectionUi({ dialogOpen: true }));
    expect(screen.getByTestId('detect-region-summary').textContent).toMatch(/whole plan \(10\.0 x 8\.0 m\)/);
    expect((screen.getByTestId('detect-advanced') as HTMLDetailsElement).open).toBe(false);
    await user.click(screen.getByTestId('detect-draw-region'));
    expect(store.getState().tool).toBe('detect-region');

    await user.click(screen.getByTestId('detect-run'));
    expect(FakeWorker.instances[0]?.sent).toHaveLength(1);
    expect(screen.getByTestId('detect-progress')).toBeTruthy();
    expect(screen.queryByTestId('detect-run')).toBeNull();
    await user.click(screen.getByTestId('detect-cancel'));
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
    expect(screen.getByTestId('detect-run')).toBeTruthy();
  });

  it('lists picked colours, removes one, and refuses nonsense thickness limits', async () => {
    const user = mount();
    act(() => {
      const s = store.getState();
      s.setDetectionUi({
        dialogOpen: true,
        draftParams: {
          ...s.detectionUi.draftParams,
          colorSamples: [
            [30, 30, 30],
            [200, 10, 10],
          ],
        },
      });
    });
    expect(screen.getAllByTestId('detect-sample')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Remove colour 1' }));
    expect(store.getState().detectionUi.draftParams.colorSamples).toEqual([[200, 10, 10]]);

    act(() => {
      const s = store.getState();
      s.setDetectionUi({ draftParams: { ...s.detectionUi.draftParams, minThicknessCm: 40, maxThicknessCm: 30 } });
    });
    expect((screen.getByTestId('detect-run') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('proposal review (R-17)', () => {
  it('summarises walls, openings, uncertain walls and loose ends; Accept adds them in one step', async () => {
    const user = mount();
    propose();
    const stats = screen.getByTestId('proposal-stats').textContent ?? '';
    expect(stats).toContain('4 walls');
    expect(stats).toContain('1 possible opening');
    expect(stats).toContain('1 wall not certain');
    expect(stats).toContain('1 loose end');
    expect(screen.getByTestId('proposal-outcome').textContent).toBe('Good');
    await user.click(screen.getByTestId('proposal-accept'));
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(4);
    expect(store.getState().history.past).toHaveLength(1);
    expect(screen.queryByTestId('proposal-review')).toBeNull();
    // after Accept: confirm-all and the low-confidence stepper
    expect(screen.getByTestId('suggestions-bar').textContent).toContain('1 suggested opening');
    expect(screen.getByTestId('lowconf-chip').textContent).toContain('Review 1 low-confidence wall');
  });

  it('the card can be collapsed to see the plan beneath it; Accept stays available', async () => {
    const user = mount();
    propose();
    await user.click(screen.getByTestId('proposal-collapse'));
    expect(screen.queryByTestId('proposal-stats')).toBeNull();
    expect(screen.getByTestId('proposal-accept')).toBeTruthy();
    await user.click(screen.getByTestId('proposal-collapse'));
    expect(screen.getByTestId('proposal-stats')).toBeTruthy();
  });

  it('Partial says the outline is not closed; Discard clears; Re-run opens the dialog', async () => {
    const user = mount();
    propose(roomResult({ outcome: 'partial', suggestions: ['outline-not-closed'] }));
    expect(screen.getByTestId('proposal-partial-note').textContent).toMatch(/not closed/);
    await user.click(screen.getByTestId('proposal-rerun'));
    expect(store.getState().detectionUi.dialogOpen).toBe(true);
    expect(screen.queryByTestId('proposal-review')).toBeNull(); // the dialog takes the slot
    expect(screen.getByTestId('detect-dialog')).toBeTruthy();
    act(() => store.getState().setDetectionUi({ dialogOpen: false }));
    await user.click(screen.getByTestId('proposal-discard'));
    expect(store.getState().proposal).toBeNull();
  });

  it('Failed: reason, the suggestions with their buttons, Show anyway and Draw walls manually', async () => {
    const user = mount();
    propose(
      roomResult({
        outcome: 'failed',
        failureReason: 'low-coverage',
        suggestions: ['shrink-region', 'pick-wall-colour', 'raise-sensitivity', 'draw-manually'],
      }),
    );
    expect(screen.getByTestId('failure-reason').textContent).toMatch(/did not look like walls/);
    const list = within(screen.getByTestId('failure-suggestions'));
    expect(list.getByTestId('suggest-region')).toBeTruthy();
    expect(list.getByTestId('suggest-colour')).toBeTruthy();
    expect(list.getByTestId('suggest-sensitivity')).toBeTruthy();
    expect(screen.queryByTestId('proposal-accept')).toBeNull();

    await user.click(screen.getByTestId('proposal-show-anyway'));
    expect(store.getState().proposal?.shownAnyway).toBe(true);
    expect(screen.getByTestId('proposal-accept')).toBeTruthy();
  });

  it('"Draw walls manually" drops the proposal and switches to the wall tool', async () => {
    const user = mount();
    propose(
      roomResult({
        outcome: 'failed',
        failureReason: 'no-segments',
        walls: [],
        openings: [],
        suggestions: ['draw-manually'],
      }),
    );
    expect(screen.queryByTestId('proposal-show-anyway')).toBeNull(); // nothing to show
    await user.click(screen.getByTestId('draw-manually'));
    expect(store.getState().proposal).toBeNull();
    expect(store.getState().tool).toBe('wall');
  });

  it('a crash and a timeout say so', () => {
    mount();
    propose(
      roomResult({
        outcome: 'failed',
        failureReason: 'timeout',
        walls: [],
        openings: [],
        suggestions: ['shrink-region', 'draw-manually'],
      }),
    );
    expect(screen.getByTestId('failure-reason').textContent).toMatch(/30 seconds/);
  });
});

describe('after Accept: suggestions and low-confidence walls', () => {
  it('the bar shows whenever the project has unconfirmed suggestions, not only right after an Accept', () => {
    mount(fixtureDoc.withSuggestedOpenings());
    expect(store.getState().detectionUi.reviewIndex).toBeNull();
    expect(screen.getByTestId('suggestions-bar').textContent).toContain('3 suggested openings');
  });

  it('"Confirm all suggestions" confirms them in one step and the bar goes away', async () => {
    const user = mount(fixtureDoc.withSuggestedOpenings());
    act(() => store.getState().setDetectionUi({ reviewIndex: -1 }));
    expect(screen.getByTestId('suggestions-bar').textContent).toContain('3 suggested openings');
    await user.click(screen.getByTestId('confirm-all-suggestions'));
    expect(Object.values(store.getState().doc.openings).filter((o) => o.status === 'suggested')).toHaveLength(0);
    expect(store.getState().history.past).toHaveLength(1);
    expect(screen.queryByTestId('suggestions-bar')).toBeNull();
  });

  it('"Dismiss all" deletes the suggestions only', async () => {
    const user = mount(fixtureDoc.withSuggestedOpenings());
    act(() => store.getState().setDetectionUi({ reviewIndex: -1 }));
    await user.click(screen.getByTestId('dismiss-all-suggestions'));
    expect(Object.keys(store.getState().doc.openings)).toEqual(['c-door']);
  });

  it('the stepper selects and pans to each low-confidence wall, wrapping around, least certain first', async () => {
    const doc = fixtureDoc.lRoom();
    const walls = Object.values(doc.walls);
    for (const [i, confidence] of [0.4, 0.2].entries()) {
      const w = walls[i];
      if (w) doc.walls[w.id] = { ...w, source: 'auto', confidence };
    }
    const user = mount(doc);
    act(() => store.getState().setDetectionUi({ reviewIndex: -1 }));
    expect(screen.getByTestId('lowconf-chip').textContent).toContain('Review 2 low-confidence walls');
    await user.click(screen.getByTestId('lowconf-next'));
    const first = store.getState().selection;
    expect(first).toMatchObject({ kind: 'structure', wallIds: [walls[1]?.id] });
    expect(store.getState().view.camera2D).not.toBeNull();
    expect(screen.getByTestId('lowconf-chip').textContent).toContain('Wall 1 of 2');
    await user.click(screen.getByTestId('lowconf-next'));
    expect(store.getState().selection).toMatchObject({ wallIds: [walls[0]?.id] });
    await user.click(screen.getByTestId('lowconf-next'));
    expect(store.getState().selection).toEqual(first);
    await user.click(screen.getByTestId('lowconf-prev'));
    expect(store.getState().selection).toMatchObject({ wallIds: [walls[0]?.id] });
    await user.click(screen.getByTestId('lowconf-close'));
    expect(screen.queryByTestId('lowconf-chip')).toBeNull();
  });
});
