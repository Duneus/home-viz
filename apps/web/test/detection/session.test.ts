import { setCalibration, updateOpening } from '@hvm/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptProposal,
  cancelDetection,
  discardProposal,
  setDetectionHost,
  showProposalAnyway,
  startDetection,
} from '../../src/detection/session';
import { installDetectionSubscriptions } from '../../src/detection/useDetectionSubscriptions';
import { DetectionHost } from '../../src/detection/workerHost';
import { confirmAllSuggestions } from '../../src/editor/actions/detection';
import type { AppStoreApi } from '../../src/store/store';
import { asWorker, detectStore, FakeWorker, resetWorkers, roomResult, wallOf } from './support';

vi.mock('../../src/api/endpoints', () => ({ createDetectionRun: vi.fn(async () => ({ id: 'server-run-1' })) }));

let store: AppStoreApi;
let stop: () => void;

const worker = () => FakeWorker.instances[FakeWorker.instances.length - 1] as FakeWorker;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Runs detection and answers it with `result`. */
async function runWith(result = roomResult()) {
  startDetection(store);
  worker().reply({ type: 'result', runId: worker().lastRunId, result, maskPreview: null });
  await flush();
}

beforeEach(() => {
  resetWorkers();
  setDetectionHost(new DetectionHost({ createWorker: () => asWorker(new FakeWorker()) }));
  store = detectStore();
  stop = installDetectionSubscriptions(store);
});
afterEach(() => {
  stop();
  setDetectionHost(null);
});

describe('run lifecycle (R-15)', () => {
  it('sends the ROI, calibration and existing walls; shows progress; ends in a proposal with geometry', async () => {
    startDetection(store);
    const msg = worker().sent[0];
    expect(msg).toMatchObject({ rasterUrl: '/files/plan-1/raster.png', cmPerPx: 1, wantMask: true });
    expect(msg?.params.roiPx).toEqual({ x: 0, y: 0, width: 1000, height: 800 });
    expect(store.getState().detectionUi.status).toBe('running');

    worker().reply({ type: 'progress', runId: worker().lastRunId, stage: 'wallMask', fraction: 0.4 });
    expect(store.getState().detectionUi.progress).toEqual({ stage: 'wallMask', fraction: 0.4 });

    worker().reply({ type: 'result', runId: worker().lastRunId, result: roomResult(), maskPreview: null });
    await flush();
    const s = store.getState();
    expect(s.detectionUi).toMatchObject({ status: 'done', progress: null, dialogOpen: false });
    expect(s.proposal?.result.walls).toHaveLength(4);
    expect(Object.keys(s.proposal?.geometry.solids ?? {})).toHaveLength(4);
    expect(s.proposal?.calibrationAtRun).toEqual(s.doc.calibration);
    expect(s.history.past).toHaveLength(0); // nothing touches the document before Accept
    await flush();
    expect(store.getState().proposal?.runId).toBe('server-run-1'); // diagnostics id arrives afterwards
  });

  it('Cancel terminates the run and leaves nothing behind', () => {
    startDetection(store);
    const w = worker();
    cancelDetection(store);
    expect(w.terminated).toBe(true);
    expect(store.getState().detectionUi).toMatchObject({ status: 'idle', progress: null });
    expect(store.getState().proposal).toBeNull();
  });

  it('a failed outcome shows the mask preview and keeps its walls hidden until "Show anyway"', async () => {
    await runWith(
      roomResult({ outcome: 'failed', failureReason: 'low-coverage', suggestions: ['shrink-region', 'draw-manually'] }),
    );
    expect(store.getState().detectionUi.showMask).toBe(true);
    expect(store.getState().proposal?.shownAnyway).toBe(false);
    showProposalAnyway(store);
    expect(store.getState().proposal?.shownAnyway).toBe(true);
  });

  it('Discard clears the proposal and nothing else', async () => {
    await runWith();
    discardProposal(store);
    expect(store.getState().proposal).toBeNull();
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(0);
  });
});

describe('stale-proposal rule (A§7.10)', () => {
  it('recalibrating while a proposal is pending clears it with the toast', async () => {
    await runWith();
    store.getState().execute('Recalibrate', (d) => {
      setCalibration(d, { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 120 });
    });
    expect(store.getState().proposal).toBeNull();
    expect(store.getState().toasts.map((t) => t.text)).toContain(
      'Detection proposal discarded because the scale changed.',
    );
  });

  it('undoing a recalibration clears a proposal made after it, too', async () => {
    store.getState().execute('Recalibrate', (d) => {
      setCalibration(d, { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 120 });
    });
    await runWith();
    store.getState().undo();
    expect(store.getState().proposal).toBeNull();
  });

  it('recalibrating while a run is in flight cancels it and its late answer is dropped', async () => {
    startDetection(store);
    const w = worker();
    store.getState().execute('Recalibrate', (d) => {
      setCalibration(d, { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 120 });
    });
    expect(w.terminated).toBe(true);
    expect(store.getState().detectionUi.status).toBe('idle');
    await flush();
    expect(store.getState().proposal).toBeNull();
    expect(store.getState().toasts.map((t) => t.text)).toContain('Detection cancelled because the scale changed.');
  });

  it('a wall drawn over the proposal while reviewing is filtered out of it (refilter on edit)', async () => {
    await runWith();
    expect(store.getState().proposal?.result.walls).toHaveLength(4);
    store.getState().execute('Draw wall', (d) => {
      d.walls.mine = { ...wallOfDoc(), id: 'mine' };
    });
    const walls = store.getState().proposal?.result.walls ?? [];
    expect(walls.map((w) => w.tempId)).not.toContain('w0');
    expect(walls).toHaveLength(3);
    expect(Object.keys(store.getState().proposal?.geometry.solids ?? {})).toHaveLength(3);
  });

  it('an edit that does not touch walls or openings leaves the proposal alone', async () => {
    await runWith();
    const before = store.getState().proposal;
    store.getState().setSelection({ kind: 'none' });
    expect(store.getState().proposal).toBe(before);
  });
});

function wallOfDoc() {
  return {
    id: 'mine',
    a: { x: 0, y: 0 },
    b: { x: 400, y: 0 },
    thicknessCm: 12,
    heightCm: 260,
    source: 'manual' as const,
    confidence: null,
    detectionRunId: null,
  };
}

describe('Accept (R-17)', () => {
  it('is ONE undo step; walls are auto, openings suggested; proposal cleared; the first accept sets the defaults', async () => {
    await runWith();
    expect(acceptProposal(store)).toBe(true);
    const s = store.getState();
    expect(s.history.past.map((h) => h.label)).toEqual(['Accept detection']);
    expect(Object.keys(s.doc.walls)).toHaveLength(4);
    expect(Object.values(s.doc.openings).map((o) => o.status)).toEqual(['suggested']);
    expect(s.proposal).toBeNull();
    expect(s.doc.settings.firstDetectionAccepted).toBe(true);
    expect(s.detectionUi.reviewIndex).toBe(-1); // the "review" chip is armed
    expect(s.view.viewMode).toBe('split'); // the first walls make the 3D view worth showing
    expect(s.toasts.at(-1)?.text).toMatch(/Added 4 walls and 1 suggested opening/);

    s.undo();
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(0);
  });

  it('re-runs the additive filter against the CURRENT document: a wall drawn meanwhile is not duplicated', async () => {
    await runWith();
    // simulate an edit the subscription did not see (e.g. a late undo): accept must still filter
    const pending = store.getState().proposal;
    stop();
    store.getState().setProposal(pending);
    store.getState().execute('Draw wall', (d) => {
      d.walls.mine = wallOfDoc();
    });
    expect(acceptProposal(store)).toBe(true);
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(4); // mine + 3 new, not 5
    stop = installDetectionSubscriptions(store);
  });

  it('with nothing new to add it explains and keeps the proposal', async () => {
    await runWith(roomResult({ walls: [wallOf('w0', [0, 0], [400, 0])], openings: [] }));
    store.getState().execute('Draw wall', (d) => {
      d.walls.mine = wallOfDoc();
    });
    expect(acceptProposal(store)).toBe(false);
    expect(store.getState().history.past).toHaveLength(1);
  });

  it('a later region run is additive and leaves the first-accept settings alone', async () => {
    await runWith();
    acceptProposal(store);
    store.getState().execute('thickness', (d) => {
      d.settings.defaultWallThicknessCm = 20;
    });
    await runWith(roomResult({ walls: [wallOf('x', [600, 0], [900, 0])], openings: [] }));
    acceptProposal(store);
    expect(store.getState().doc.settings.defaultWallThicknessCm).toBe(20);
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(5);
  });
});

describe('Confirm all suggestions (final review)', () => {
  it('confirms each as its guessed type, passage above 120 cm, with the defaults of that type, in one step', async () => {
    await runWith(
      roomResult({
        openings: [
          { tempId: 'd', wallTempId: 'w0', offsetCm: 100, widthCm: 90, guessedType: 'door' },
          { tempId: 'wide', wallTempId: 'w0', offsetCm: 300, widthCm: 150, guessedType: 'door' },
          { tempId: 'win', wallTempId: 'w2', offsetCm: 200, widthCm: 150, guessedType: 'window' },
        ],
      }),
    );
    acceptProposal(store);
    const stepsBefore = store.getState().history.past.length;
    expect(confirmAllSuggestions(store)).toBe(3);
    const open = Object.values(store.getState().doc.openings);
    expect(open.every((o) => o.status === 'confirmed')).toBe(true);
    const sorted = open.map((o) => `${o.type}:${o.widthCm}:${o.heightCm}:${o.sillCm}`).sort();
    expect(sorted).toEqual(['door:90:205:0', 'passage:150:205:0', 'window:150:120:90']);
    expect(store.getState().history.past.length).toBe(stepsBefore + 1);
    expect(confirmAllSuggestions(store)).toBe(0); // nothing left
    store.getState().undo();
    expect(Object.values(store.getState().doc.openings).every((o) => o.status === 'suggested')).toBe(true);
  });

  it('does not touch confirmed openings', async () => {
    await runWith();
    acceptProposal(store);
    const id = Object.keys(store.getState().doc.openings)[0] as string;
    store.getState().execute('Confirm', (d) => updateOpening(d, id, { status: 'confirmed' }));
    expect(confirmAllSuggestions(store)).toBe(0);
  });
});
