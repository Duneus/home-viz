import type { Calibration } from '@hvm/domain';
import { useEffect } from 'react';
import { regionOfRoi } from '../editor/tools/detectRegion';
import { selectCmPerPx } from '../store/selectors';
import { type AppStoreApi, useAppStoreApi } from '../store/store';
import { onCalibrationChanged, refilterProposal, resetDetection } from './session';

const sameCalibration = (a: Calibration | null, b: Calibration | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.lengthCm === b.lengthCm &&
    a.p1.x === b.p1.x &&
    a.p1.y === b.p1.y &&
    a.p2.x === b.p2.x &&
    a.p2.y === b.p2.y);

/**
 * While the dialog is open and no tool is drawing an overlay, the plan shows the search region: the draft ROI as a
 * `region` overlay. Switching tools clears `toolOverlay`, so this puts it back; it goes away with the dialog.
 */
export function syncRegionOverlay(store: AppStoreApi): void {
  const s = store.getState();
  const scale = selectCmPerPx(s);
  if (s.detectionUi.dialogOpen && scale !== null && s.plan) {
    if (s.toolOverlay === null) {
      const { a, b } = regionOfRoi(s.detectionUi.draftParams.roiPx, scale);
      s.setOverlay({ kind: 'region', a, b });
    }
  } else if (s.toolOverlay?.kind === 'region' && s.tool !== 'detect-region') {
    s.setOverlay(null);
  }
}

/** Installs the A§7.10 store rules for one open project; returns the unsubscribe. */
export function installDetectionSubscriptions(store: AppStoreApi): () => void {
  const stops = [
    // Stale proposal: a changed scale cancels a run and clears a proposal.
    store.subscribe(
      (s) => s.doc.calibration,
      () => onCalibrationChanged(store),
      {
        equalityFn: sameCalibration,
      },
    ),
    // Wall or opening edits while a proposal is pending: it is re-filtered against the new document (R-20).
    store.subscribe(
      (s) => s.doc,
      (doc, prev) => {
        if (doc.walls !== prev.walls || doc.openings !== prev.openings) refilterProposal(store);
      },
    ),
    // Leaving Plan setup ends a detection (its tools only exist there).
    store.subscribe(
      (s) => s.view.step,
      (step) => {
        if (step !== 'setup') resetDetection(store);
      },
    ),
    store.subscribe(
      (s) => [s.detectionUi.dialogOpen, s.detectionUi.draftParams.roiPx, s.toolOverlay, s.tool] as const,
      () => syncRegionOverlay(store),
      { equalityFn: (a, b) => a.every((v, i) => v === b[i]) },
    ),
  ];
  syncRegionOverlay(store);
  return () => {
    for (const stop of stops) stop();
    resetDetection(store);
  };
}

/** Mounted once by WorkspaceScreen. */
export function useDetectionSubscriptions(): void {
  const store = useAppStoreApi();
  useEffect(() => installDetectionSubscriptions(store), [store]);
}
