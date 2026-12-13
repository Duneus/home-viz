import {
  type Calibration,
  cmPerPx,
  DomainError,
  type ProjectDoc,
  type RescaleReport,
  rescalePercentLabel,
  setCalibration,
  type Vec2,
} from '@hvm/domain';
import { produce } from 'immer';
import { createStore } from 'zustand/vanilla';
import { reportActionError } from '../../store/errors';
import type { AppStoreApi } from '../../store/store';

/**
 * What happens after the Calibrate tool has two points (R-11, R-13): ask for the real length, then either apply the scale
 * or, when something was already traced from the plan, show the effect of the change and ask for confirmation. The tool
 * and the two dialogs (`workspace/RecalibrateDialog.tsx`) meet here.
 */

/** The reference line, in working-raster px, waiting for its real length. */
export interface LengthPrompt {
  store: AppStoreApi;
  p1: Vec2;
  p2: Vec2;
}

/** A recalibration that changes existing content; applied only when the user confirms. */
export interface RecalibrationPrompt {
  store: AppStoreApi;
  cal: Calibration;
}

export interface CalibrationUi {
  length: LengthPrompt | null;
  confirm: RecalibrationPrompt | null;
}

export const calibrationUi = createStore<CalibrationUi>(() => ({ length: null, confirm: null }));

export const askLength = (prompt: LengthPrompt): void => calibrationUi.setState({ length: prompt, confirm: null });
export const closeCalibrationDialogs = (): void => calibrationUi.setState({ length: null, confirm: null });

/** Walls, openings and items (all layouts) that a recalibration would scale. */
export function tracedContent(doc: ProjectDoc): { walls: number; openings: number; items: number } {
  return {
    walls: Object.keys(doc.walls).length,
    openings: Object.keys(doc.openings).length,
    items: Object.keys(doc.placements).length,
  };
}

/** The scale factor `cal` would apply to the document, or null for the first calibration. */
export function scaleFactor(doc: ProjectDoc, cal: Calibration): number | null {
  return doc.calibration ? cmPerPx(cal) / cmPerPx(doc.calibration) : null;
}

export type Preview = { ok: true; report: RescaleReport } | { ok: false; message: string };

/** Runs the recalibration on a throw-away copy: what it would do, or why it is refused (R-13 world-extent check). */
export function previewRecalibration(doc: ProjectDoc, cal: Calibration): Preview {
  try {
    const result: { report: RescaleReport | null } = { report: null };
    produce(doc, (draft) => {
      result.report = setCalibration(draft, cal);
    });
    return result.report
      ? { ok: true, report: result.report }
      : { ok: false, message: 'There is no scale to change yet.' };
  } catch (e) {
    if (e instanceof DomainError) {
      return {
        ok: false,
        message:
          e.code === 'OUT_OF_WORLD'
            ? 'This scale would place the plan outside the supported area. Check the length you entered.'
            : e.message,
      };
    }
    throw e;
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Side effects of a rescale the user should hear about (R-13): removed walls, thickness limits, openings. */
export function consequencesOf(report: RescaleReport, tense: 'will' | 'did'): string[] {
  const out: string[] = [];
  const be = (will: string, did: string) => (tense === 'will' ? will : did);
  if (report.droppedWallIds.length > 0) {
    out.push(
      `${plural(report.droppedWallIds.length, 'wall', 'walls')} ${be('would become', 'became')} shorter than 1 cm and ${be('will be', 'were')} removed.`,
    );
  }
  if (report.clampedWallIds.length > 0) {
    out.push(
      `${plural(report.clampedWallIds.length, 'wall', 'walls')} ${be('reach', 'reached')} the thickness limit (2 to 100 cm).`,
    );
  }
  if (report.shrunkOpeningIds.length > 0) {
    out.push(
      `${plural(report.shrunkOpeningIds.length, 'opening', 'openings')} ${be('will be', 'were')} made narrower to fit.`,
    );
  }
  if (report.deletedOpeningIds.length > 0) {
    out.push(
      `${plural(report.deletedOpeningIds.length, 'opening', 'openings')} no longer ${be('fit and will be', 'fit and were')} removed.`,
    );
  }
  return out;
}

/** "Everything traced from the plan grows by 7.3 %" (R-13). */
export const changeSentence = (k: number): string => `Everything traced from the plan ${rescalePercentLabel(k)}`;

/** The scale as the status bar shows it. */
export const scaleText = (cal: Calibration): string => `1 px = ${Number(cmPerPx(cal).toFixed(2))} cm`;

/** Sets the scale as one undo step, tells the user what happened, and leaves the Calibrate tool. Returns false when refused. */
export function applyCalibration(store: AppStoreApi, cal: Calibration): boolean {
  const s = store.getState();
  const recalibrating = s.doc.calibration !== null;
  let report: RescaleReport | null;
  try {
    report = s.execute(recalibrating ? 'Recalibrate' : 'Set scale', (d) => setCalibration(d, cal));
  } catch (e) {
    if (reportActionError(store, e)) return false;
    throw e;
  }
  closeCalibrationDialogs();
  const after = store.getState();
  after.setOverlay(null);
  after.setTool('select');
  if (!recalibrating || !report) {
    after.pushToast({
      kind: 'info',
      text: `Scale set (${scaleText(cal)}). Check it with the Measure tool (M), then trace the walls or detect them.`,
      ttlMs: 9000,
    });
    return true;
  }
  const lines = [`${changeSentence(report.k)}.`, ...consequencesOf(report, 'did')];
  const version = after.docVersion;
  after.pushToast({
    kind: report.k !== 1 && consequencesOf(report, 'did').length > 0 ? 'warning' : 'info',
    text: `Scale changed (${scaleText(cal)}). ${lines.join(' ')}`,
    ttlMs: 12_000,
    action: {
      label: 'Undo',
      run: () => {
        const now = store.getState();
        if (now.docVersion === version) {
          now.undo();
          return;
        }
        // Undo would revert the latest edit, not the scale change: say so instead of undoing the wrong thing.
        now.pushToast({
          kind: 'info',
          text: 'You have edited the plan since the scale changed, so this Undo is off. Press Ctrl/Cmd+Z to step back through your edits.',
        });
      },
    },
  });
  return true;
}

/**
 * The user entered the real length of the reference line. The first calibration is applied at once; a recalibration
 * of a plan with content first shows its effect (RecalibrateDialog) unless nothing would change.
 */
export function submitLength(prompt: LengthPrompt, lengthCm: number): void {
  const { store, p1, p2 } = prompt;
  const cal: Calibration = { p1, p2, lengthCm };
  const doc = store.getState().doc;
  const k = scaleFactor(doc, cal);
  const content = tracedContent(doc);
  const hasContent = content.walls + content.openings + content.items > 0;
  if (k !== null && hasContent && Math.abs(k - 1) > 1e-9) {
    calibrationUi.setState({ length: null, confirm: { store, cal } });
    return;
  }
  applyCalibration(store, cal);
}
