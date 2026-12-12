import { acceptDetection, type DetectionParams } from '@hvm/domain';
import { createDetectionRun } from '../api/endpoints';
import { newId, pushUndoToast, reportText } from '../editor/actions/structure';
import { reportActionError } from '../store/errors';
import { selectCmPerPx } from '../store/selectors';
import type { AppStoreApi, DetectionProposal } from '../store/store';
import { buildProposal, countProposal, type ProposalResult, proposalGeometry, refilterAgainst } from './proposal';
import { clampRoi } from './roi';
import { toAcceptInput } from './toAcceptInput';
import { DetectionHost, type DetectionRunOutcome } from './workerHost';

/** Per open project: the running request and the proposal's unfiltered result (the base for re-filtering). */
interface Slot {
  cancel: (() => void) | null;
  /** Counts started runs; an answer of an older run is dropped. */
  token: number;
  raw: ProposalResult | null;
  /** The run that produced the current proposal (for the best-effort run id patch). */
  proposalToken: number;
  accepting: boolean;
}
const slots = new WeakMap<AppStoreApi, Slot>();
function slotOf(store: AppStoreApi): Slot {
  let slot = slots.get(store);
  if (!slot) {
    slot = { cancel: null, token: 0, raw: null, proposalToken: 0, accepting: false };
    slots.set(store, slot);
  }
  return slot;
}

let host: DetectionHost | null = null;
const defaultHost = () =>
  new DetectionHost({
    createWorker: () => new Worker(new URL('../workers/detection.worker.ts', import.meta.url), { type: 'module' }),
  });
const hostOf = (): DetectionHost => {
  host ??= defaultHost();
  return host;
};

/** Tests inject a host with a fake worker; `null` restores the real one. */
export function setDetectionHost(next: DetectionHost | null): void {
  host?.dispose();
  host = next;
}

function closeBitmap(proposal: DetectionProposal | null): void {
  proposal?.maskPreview?.bitmap.close?.();
}

/** Replaces the proposal and releases the mask bitmap of the old one. */
function replaceProposal(store: AppStoreApi, next: DetectionProposal | null): void {
  const prev = store.getState().proposal;
  store.getState().setProposal(next);
  if (prev && prev.maskPreview !== next?.maskPreview) closeBitmap(prev);
}

export function isRunning(store: AppStoreApi): boolean {
  return store.getState().detectionUi.status === 'running';
}

/** R-15: cancel = terminate the worker. The proposal (if any) is left alone. */
export function cancelDetection(store: AppStoreApi): void {
  const slot = slotOf(store);
  slot.token++;
  slot.cancel?.();
  slot.cancel = null;
  if (isRunning(store)) store.getState().setDetectionUi({ status: 'idle', progress: null });
}

/** Run detection with the draft parameters (R-15, R-16). */
export function startDetection(store: AppStoreApi): void {
  const s = store.getState();
  const plan = s.plan;
  const cmPerPx = selectCmPerPx(s);
  const calibration = s.doc.calibration;
  if (!plan || !calibration || cmPerPx === null) {
    s.pushToast({ kind: 'info', text: 'Import a plan and set the scale first.' });
    return;
  }
  const slot = slotOf(store);
  slot.cancel?.();
  const token = ++slot.token;
  const params: DetectionParams = {
    ...s.detectionUi.draftParams,
    roiPx: clampRoi(s.detectionUi.draftParams.roiPx, plan),
  };
  const calibrationAtRun = calibration;
  const startedAt = performance.now();
  s.setDetectionUi({ status: 'running', progress: { stage: 'resample', fraction: 0 }, reviewIndex: null });

  const handle = hostOf().run(
    {
      runId: crypto.randomUUID(),
      rasterUrl: plan.rasterUrl,
      cmPerPx,
      params,
      existing: { walls: Object.values(s.doc.walls), openings: Object.values(s.doc.openings) },
      wantMask: true,
    },
    (progress) => {
      if (slot.token === token) store.getState().setDetectionUi({ progress });
    },
  );
  slot.cancel = handle.cancel;
  void handle.promise.then((outcome) => {
    if (slot.token !== token) {
      if (outcome.kind === 'done') outcome.maskPreview?.bitmap.close?.();
      return;
    }
    slot.cancel = null;
    receive(store, outcome, { params, calibrationAtRun, durationMs: performance.now() - startedAt });
  });
}

function receive(
  store: AppStoreApi,
  outcome: DetectionRunOutcome,
  run: { params: DetectionParams; calibrationAtRun: DetectionProposal['calibrationAtRun']; durationMs: number },
): void {
  const slot = slotOf(store);
  const ui = store.getState().setDetectionUi;
  if (outcome.kind === 'cancelled') {
    ui({ status: 'idle', progress: null });
    return;
  }
  const s = store.getState();
  // The document may have changed while the worker ran: filter against what is there now (R-20).
  const result = outcome.result.walls.length > 0 ? refilterAgainst(outcome.result, s.doc) : outcome.result;
  slot.raw = outcome.result;
  slot.proposalToken = slot.token;
  const proposal = buildProposal({
    result,
    params: run.params,
    maskPreview: outcome.maskPreview,
    calibrationAtRun: run.calibrationAtRun,
    wallHeightCm: s.doc.settings.defaultWallHeightCm,
  });
  replaceProposal(store, proposal);
  ui({ status: 'done', progress: null, dialogOpen: false, showMask: result.outcome === 'failed', reviewIndex: null });
  recordRun(store, proposal, run.durationMs);
}

/** Diagnostics, best effort (A§7.10): the proposal never waits for it, and a failure is not shown. */
function recordRun(store: AppStoreApi, proposal: DetectionProposal, durationMs: number): void {
  const slot = slotOf(store);
  const token = slot.proposalToken;
  createDetectionRun(store.getState().projectId, {
    params: proposal.params,
    outcome: proposal.result.outcome,
    coverage: proposal.result.stats.coverage,
    durationMs,
    wallCount: proposal.result.walls.length,
  })
    .then(({ id }) => {
      const current = store.getState().proposal;
      if (current && slot.proposalToken === token && current.runId === null) {
        store.getState().setProposal({ ...current, runId: id });
      }
    })
    .catch(() => {});
}

/** Wall edits while a proposal is pending: filter the original result against the document as it is now. */
export function refilterProposal(store: AppStoreApi): void {
  const slot = slotOf(store);
  const s = store.getState();
  const current = s.proposal;
  if (!current || !slot.raw || slot.accepting) return;
  const result = refilterAgainst(slot.raw, s.doc);
  s.setProposal({
    ...current,
    result,
    geometry: proposalGeometry(result, s.doc.settings.defaultWallHeightCm),
  });
}

/** R-17 Discard (and the end of any review): the proposal and its mask go, nothing else is touched. */
export function discardProposal(store: AppStoreApi): void {
  const slot = slotOf(store);
  slot.raw = null;
  replaceProposal(store, null);
  const ui = store.getState().detectionUi;
  if (ui.status === 'done' || ui.showMask) store.getState().setDetectionUi({ status: 'idle', showMask: false });
}

/** "Show anyway" on a failed outcome. */
export function showProposalAnyway(store: AppStoreApi): void {
  const p = store.getState().proposal;
  if (p && !p.shownAnyway) store.getState().setProposal({ ...p, shownAnyway: true });
}

/** A§7.10 stale-proposal rule: a changed scale cancels a run and clears a proposal. */
export function onCalibrationChanged(store: AppStoreApi): void {
  const s = store.getState();
  if (isRunning(store)) {
    cancelDetection(store);
    s.pushToast({ kind: 'info', text: 'Detection cancelled because the scale changed.' });
  }
  if (store.getState().proposal) {
    discardProposal(store);
    s.pushToast({ kind: 'info', text: 'Detection proposal discarded because the scale changed.' });
  }
}

/** Cancels, discards and closes everything (project closed, or the Plan setup step was left). */
export function resetDetection(store: AppStoreApi): void {
  cancelDetection(store);
  discardProposal(store);
  store
    .getState()
    .setDetectionUi({ dialogOpen: false, status: 'idle', progress: null, showMask: false, reviewIndex: null });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * R-17 Accept: re-filter against the CURRENT document (A§7.10), then ONE undo step `acceptDetection`. Returns false
 * when nothing was added (a message says why).
 */
export function acceptProposal(store: AppStoreApi): boolean {
  const slot = slotOf(store);
  const s = store.getState();
  const proposal = s.proposal;
  if (!proposal || s.gesture) return false;
  const result = refilterAgainst(slot.raw ?? proposal.result, s.doc);
  if (result.walls.length === 0) {
    s.pushToast({ kind: 'info', text: 'Everything detected is already drawn, so there is nothing to add.' });
    return false;
  }
  const input = toAcceptInput(result, { runId: proposal.runId, newId });
  const wallsBefore = Object.keys(s.doc.walls).length;
  const openingsBefore = Object.keys(s.doc.openings).length;
  slot.accepting = true;
  let report: ReturnType<typeof acceptDetection>;
  try {
    report = s.execute('Accept detection', (d) => acceptDetection(d, input));
  } catch (e) {
    slot.accepting = false;
    if (!reportActionError(store, e)) throw e;
    return false;
  }
  slot.accepting = false;

  const after = store.getState();
  const walls = Object.keys(after.doc.walls).length - wallsBefore;
  const openings = Object.keys(after.doc.openings).length - openingsBefore;
  const lowConfidence = input.walls.filter((w) => w.confidence < 0.5).length;
  discardProposal(store);
  after.setSelection({ kind: 'none' });
  after.setDetectionUi({ dialogOpen: false, reviewIndex: lowConfidence > 0 || openings > 0 ? -1 : null });
  if (wallsBefore === 0 && after.view.viewMode === '2d') after.setViewMode('split'); // let the 3D result show itself

  const parts = [plural(walls, 'wall', 'walls')];
  if (openings > 0) parts.push(`${plural(openings, 'suggested opening', 'suggested openings')}`);
  let text = `Added ${parts.join(' and ')}.`;
  if (report.skippedOpeningIds.length > 0) {
    text += ` ${plural(report.skippedOpeningIds.length, 'detected opening', 'detected openings')} did not fit and ${report.skippedOpeningIds.length === 1 ? 'was' : 'were'} skipped.`;
  }
  const side = reportText(report);
  if (side) text += ` ${side}`;
  pushUndoToast(store, text);
  return true;
}

/** The counts the review card shows. */
export const summaryOf = (proposal: DetectionProposal) => countProposal(proposal.result);
