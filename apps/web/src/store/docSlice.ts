import {
  type Calibration,
  type Camera3D,
  DomainError,
  type Id,
  type ProjectDoc,
  type Vec3,
  type ViewState,
} from '@hvm/domain';
import { ProjectDocSchema } from '@hvm/shared';
import { produce, produceWithPatches } from 'immer';
import type { GestureMeta } from './gesture';
import {
  affectedLayouts,
  type History,
  type HistoryStep,
  layoutToActivate,
  pushStep,
  redoStep,
  undoStep,
} from './history';
import { pruneSession } from './prune';
import type { AppStore, DocActions, ExecuteOptions } from './store';

export interface StoreAccess {
  getState(): AppStore;
  setState(partial: Partial<AppStore> | ((s: AppStore) => Partial<AppStore>)): void;
}

const DEFAULT_META: GestureMeta = { snap: null, clearances: [], warnings: [], sourceView: '2d' };

/**
 * Post-op validation (A§7.2) runs in every build (final review, must-fix #6): an op that would produce an invalid
 * document throws before it is committed, so autosave can never get stuck on a document the server rejects.
 * Cost ≈ 2 ms per committed op; gesture previews are not validated.
 */
const shouldValidate = (opts?: ExecuteOptions): boolean => opts?.validate !== false;

function validate(label: string, doc: ProjectDoc): void {
  const result = ProjectDocSchema.safeParse(doc);
  if (result.success) return;
  const issues = result.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.')}: ${i.message}`)
    .join('; ');
  throw new Error(`"${label}" produced an invalid document: ${issues}`);
}

/**
 * cm per raster px, `lengthCm / |p2 - p1|`. Same formula as the domain's `cmPerPx`, kept local because that
 * function is a stub until WP-10c and the store must work before it lands.
 */
export function calibrationScale(cal: Calibration | null): number | null {
  if (!cal) return null;
  const len = Math.hypot(cal.p2.x - cal.p1.x, cal.p2.y - cal.p1.y);
  return len > 0 ? cal.lengthCm / len : null;
}

const scaleVec = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];

/**
 * After a recalibration step (or its undo/redo) world coordinates scale by k about the origin, so the 3D camera
 * (metres, same frame) scales with them; the 2D camera is in raster px and needs nothing (A§4.6).
 */
function scaledCamera3D(camera: Camera3D | null, prev: ProjectDoc, next: ProjectDoc): Camera3D | null {
  const before = calibrationScale(prev.calibration);
  const after = calibrationScale(next.calibration);
  if (camera === null) return null;
  // First calibration (or undoing it): the old camera was in 1 px = 1 cm units, so let the view refit.
  if ((before === null) !== (after === null)) return null;
  if (before === null || after === null) return camera;
  const k = after / before;
  if (Math.abs(k - 1) < 1e-9) return camera;
  return { position: scaleVec(camera.position, k), target: scaleVec(camera.target, k) };
}

function firstLayoutId(doc: ProjectDoc): Id | null {
  let best: { id: Id; order: number } | null = null;
  for (const l of Object.values(doc.layouts))
    if (!best || l.sortOrder < best.order) best = { id: l.id, order: l.sortOrder };
  return best?.id ?? null;
}

/** State patch for any change of the committed document: version, history, pruning, view state follow-ups. */
function docChange(s: AppStore, next: ProjectDoc, history: History, step: HistoryStep | null): Partial<AppStore> {
  let activeLayoutId = s.view.activeLayoutId;
  if (step) activeLayoutId = layoutToActivate(step, activeLayoutId, next) ?? activeLayoutId;
  else if (activeLayoutId === null || !(activeLayoutId in next.layouts)) activeLayoutId = firstLayoutId(next);
  const camera3D = scaledCamera3D(s.view.camera3D, s.doc, next);
  const view: ViewState =
    activeLayoutId === s.view.activeLayoutId && camera3D === s.view.camera3D
      ? s.view
      : { ...s.view, activeLayoutId, camera3D };
  return { doc: next, docVersion: s.docVersion + 1, history, gesture: null, view, ...pruneSession(s, next) };
}

export function createDocActions(store: StoreAccess): DocActions {
  const { getState, setState } = store;

  function execute<R>(label: string, op: (d: ProjectDoc) => R, opts?: ExecuteOptions): R {
    const s = getState();
    let report: R | undefined;
    // The recipe returns nothing: immer would treat a returned report as the replacement state.
    const [next, patches, inversePatches] = produceWithPatches(s.doc, (draft) => {
      report = op(draft as ProjectDoc);
    });
    const result = report as R;
    if (patches.length === 0) return result;
    if (shouldValidate(opts)) validate(label, next);
    const step: HistoryStep = {
      label,
      patches,
      inversePatches,
      affectedLayoutIds: affectedLayouts(patches, s.doc, next),
      mergeKey: opts?.mergeKey ?? null,
      at: Date.now(),
    };
    setState((cur) => docChange(cur, next, pushStep(cur.history, step), null));
    return result;
  }

  const travel = (move: typeof undoStep): void => {
    const s = getState();
    const moved = move(s.history, s.doc);
    if (!moved) {
      if (s.gesture) setState({ gesture: null });
      return;
    }
    setState((cur) => docChange(cur, moved.doc, moved.history, moved.step));
  };

  return {
    execute,
    undo: () => travel(undoStep),
    redo: () => travel(redoStep),

    beginGesture(init) {
      setState((s) => ({ gesture: { ...init, op: () => {}, preview: s.doc, meta: DEFAULT_META } }));
    },

    updateGesture(op, meta) {
      const s = getState();
      const g = s.gesture;
      if (!g) return;
      let preview: ProjectDoc;
      try {
        preview = produce(s.doc, (draft) => {
          op(draft as ProjectDoc);
        });
      } catch (e) {
        if (e instanceof DomainError) return; // keep the last valid preview and op
        throw e;
      }
      setState({ gesture: { ...g, op, preview, meta: { ...g.meta, ...meta } } });
    },

    commitGesture() {
      const g = getState().gesture;
      if (!g) return;
      setState({ gesture: null });
      try {
        execute(g.label, g.op);
      } catch (e) {
        if (!(e instanceof DomainError)) throw e;
        getState().pushToast({ kind: 'error', text: e.message });
      }
    },

    cancelGesture() {
      if (getState().gesture) setState({ gesture: null });
    },
  };
}
