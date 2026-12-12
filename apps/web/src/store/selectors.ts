import type { Calibration, Placement, ProjectDoc, WallGeometry, Warning } from '@hvm/domain';
import { notImplemented } from '@hvm/domain';
import type { AppState } from './store';

const WP = 'WP-10a';

/* Signatures only (WP-00); WP-10a implements them, memoized on input identity. WP-11 consumes them in parallel. */

/** `s.gesture?.preview ?? s.doc`: every view renders this. */
export const selectRenderDoc: (s: AppState) => ProjectDoc = () => notImplemented('selectRenderDoc', WP);
/** `wallGeometryCached(renderDoc.walls, renderDoc.openings)`. */
export const selectGeometry: (s: AppState) => WallGeometry = () => notImplemented('selectGeometry', WP);
/** Placements of `view.activeLayoutId`, sorted by `sortIndex`. */
export const selectActivePlacements: (s: AppState) => Placement[] = () => notImplemented('selectActivePlacements', WP);
/**
 * Committed doc: computeLayoutWarnings (full pass, memoized); during an item gesture: committed warnings with the
 * dragged items' entries replaced by gesture.meta.warnings (symmetric, A§7.3).
 */
export const selectWarnings: (s: AppState) => ReadonlyMap<string, Warning[]> = () =>
  notImplemented('selectWarnings', WP);
/** `cmPerPx(doc.calibration)` or null. */
export const selectCmPerPx: (s: AppState) => number | null = () => notImplemented('selectCmPerPx', WP);
/** `doc.calibration`, for components that only need to know whether the scale is set. */
export const selectCalibration: (s: AppState) => Calibration | null = () => notImplemented('selectCalibration', WP);
