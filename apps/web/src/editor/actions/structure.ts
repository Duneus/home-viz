import {
  deleteStructure,
  type Id,
  moveWalls,
  OPENING_DEFAULTS,
  type OpeningType,
  type ProjectDoc,
  type StructureReport,
  updateOpening,
  type Vec2,
} from '@hvm/domain';
import { reportActionError } from '../../store/errors';
import type { AppStoreApi, ExecuteOptions } from '../../store/store';
import { clampOpeningOffset } from '../gestures/openingDrag';
import type { ActionContext, ActionRun, NudgeArgs } from './types';

/** Ids of new walls and openings: allocated here, never inside a domain op (ops must be deterministic). */
export const newId = (): Id => crypto.randomUUID();

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type ReportLike = Pick<StructureReport, 'shrunkOpeningIds' | 'deletedOpeningIds' | 'detachedEnds'>;

const isReport = (v: unknown): v is ReportLike =>
  typeof v === 'object' && v !== null && 'deletedOpeningIds' in v && 'shrunkOpeningIds' in v;

/** What an edit changed beyond what the user asked for (R-25), or null when it changed nothing else. */
export function reportText(r: ReportLike): string | null {
  const parts: string[] = [];
  const gone = r.deletedOpeningIds.length;
  if (gone > 0) {
    parts.push(
      `${plural(gone, 'opening', 'openings')} no longer ${gone === 1 ? 'fits' : 'fit'} and ${gone === 1 ? 'was' : 'were'} removed`,
    );
  }
  if (r.shrunkOpeningIds.length > 0) {
    parts.push(`${plural(r.shrunkOpeningIds.length, 'opening', 'openings')} resized to fit`);
  }
  if (r.detachedEnds.length > 0) {
    parts.push(`${plural(r.detachedEnds.length, 'joint', 'joints')} came apart`);
  }
  return parts.length > 0 ? `${parts.join('; ')}.` : null;
}

/** A toast whose Undo button undoes the last step, but only while that step is still the last one. */
export function pushUndoToast(store: AppStoreApi, text: string): void {
  const version = store.getState().docVersion;
  store.getState().pushToast({
    kind: 'info',
    text,
    ttlMs: 8000,
    action: {
      label: 'Undo',
      run: () => {
        if (store.getState().docVersion === version) store.getState().undo();
      },
    },
  });
}

/** R-25: the automatic side effects of an edit are announced in a toast that can undo the edit. */
export function announceReport(store: AppStoreApi, report: unknown): void {
  const text = isReport(report) ? reportText(report) : null;
  if (text) pushUndoToast(store, text);
}

/**
 * Runs a structure op as ONE history step. A `DomainError` becomes a toast and nothing changes (null); otherwise the
 * op's return value comes back, and a `StructureReport` with R-25 side effects is announced in an undoable toast.
 */
export function runStructureOp<R>(
  store: AppStoreApi,
  label: string,
  op: (d: ProjectDoc) => R,
  opts?: ExecuteOptions,
): { value: R } | null {
  try {
    const value = store.getState().execute(label, op, opts);
    announceReport(store, value);
    return { value };
  } catch (e) {
    if (!reportActionError(store, e)) throw e;
    return null;
  }
}

/* ---- Openings: the ops the inspector and the keyboard share ---- */

/**
 * Sets the type of openings and, in the same step, the height and sill of that type (`updateOpening` writes only the
 * fields it is given). With `confirm` the openings also become confirmed (R-21: choosing a type confirms a suggestion).
 */
export function setOpeningType(
  store: AppStoreApi,
  openingIds: readonly Id[],
  type: OpeningType,
  opts: { confirm: boolean },
): boolean {
  const defaults = OPENING_DEFAULTS[type];
  const label = opts.confirm ? `Confirm as ${type}` : `Change to ${type}`;
  return (
    runStructureOp(store, label, (d) => {
      for (const id of openingIds) {
        if (!(id in d.openings)) continue;
        updateOpening(d, id, {
          type,
          heightCm: defaults.heightCm,
          sillCm: defaults.sillCm,
          ...(opts.confirm ? { status: 'confirmed' as const } : {}),
        });
      }
    }) !== null
  );
}

/** R-21 dismiss: a suggested opening is deleted (one undo step). */
export function dismissOpenings(store: AppStoreApi, openingIds: readonly Id[]): boolean {
  const label = openingIds.length === 1 ? 'Dismiss opening' : 'Dismiss openings';
  return runStructureOp(store, label, (d) => deleteStructure(d, { wallIds: [], openingIds: [...openingIds] })) !== null;
}

function flipDoors(store: AppStoreApi, field: 'swing' | 'hinge'): void {
  const s = store.getState();
  if (s.selection.kind !== 'structure') return;
  const ids = s.selection.openingIds.filter((id) => s.doc.openings[id]?.type === 'door');
  if (ids.length === 0) {
    s.pushToast({ kind: 'info', text: 'Select a door first.' });
    return;
  }
  runStructureOp(store, field === 'swing' ? 'Flip door swing' : 'Flip door hinge', (d) => {
    for (const id of ids) {
      const o = d.openings[id];
      if (!o) continue;
      if (field === 'swing') updateOpening(d, id, { swing: o.swing === 'left' ? 'right' : 'left' });
      else updateOpening(d, id, { hinge: o.hinge === 'start' ? 'end' : 'start' });
    }
  });
}

function deleteSelection({ store }: ActionContext): void {
  const s = store.getState();
  if (s.gesture || s.selection.kind !== 'structure') return;
  const { wallIds, openingIds } = s.selection;
  const total = wallIds.length + openingIds.length;
  if (total === 0) return;
  const sel = { wallIds: [...wallIds], openingIds: [...openingIds] };
  const cascading = Object.values(s.doc.openings).filter(
    (o) => wallIds.includes(o.wallId) && !openingIds.includes(o.id),
  );
  const label =
    wallIds.length > 0 && openingIds.length > 0
      ? 'Delete selection'
      : wallIds.length > 0
        ? `Delete ${plural(wallIds.length, 'wall', 'walls').replace(/^1 /, '')}`
        : `Delete ${plural(openingIds.length, 'opening', 'openings').replace(/^1 /, '')}`;
  if (!runStructureOp(store, label, (d) => deleteStructure(d, sel))) return;
  if (cascading.length > 0 || total >= 3) {
    const openings = openingIds.length + cascading.length;
    const parts = [
      wallIds.length > 0 ? plural(wallIds.length, 'wall', 'walls') : null,
      openings > 0 ? plural(openings, 'opening', 'openings') : null,
    ].filter(Boolean);
    pushUndoToast(store, `Deleted ${parts.join(' and ')}.`);
  }
}

function nudge({ store }: ActionContext, args?: NudgeArgs): void {
  const s = store.getState();
  if (!args || s.gesture || s.selection.kind !== 'structure') return;
  const { wallIds, openingIds } = s.selection;
  const delta: Vec2 = { x: args.dx * args.stepCm, y: args.dy * args.stepCm };
  if (wallIds.length > 0) {
    const key = `nudge:${[...wallIds, ...openingIds].sort().join(',')}`;
    runStructureOp(store, 'Nudge walls', (d) => moveWalls(d, [...wallIds], delta), { mergeKey: key });
    return;
  }
  const moves = openingIds.flatMap((id) => {
    const o = s.doc.openings[id];
    const wall = o && s.doc.walls[o.wallId];
    if (!o || !wall) return [];
    // along-wall component of the arrow: a vertical wall moves with Up/Down, a horizontal one with Left/Right
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    if (!(length > 0)) return [];
    const along = (delta.x * (wall.b.x - wall.a.x) + delta.y * (wall.b.y - wall.a.y)) / length;
    if (Math.abs(along) < 0.5) return [];
    const target = clampOpeningOffset(s.doc, id, o.offsetCm + Math.round(along));
    return target === null ? [] : [{ id, offsetCm: target }];
  });
  if (moves.length === 0) return;
  const key = `nudge:${[...openingIds].sort().join(',')}`;
  runStructureOp(
    store,
    'Nudge openings',
    (d) => {
      for (const m of moves) updateOpening(d, m.id, { offsetCm: m.offsetCm });
    },
    { mergeKey: key },
  );
}

/** Actions for `selection.kind === 'structure'` (walls, openings). The registry dispatches here. */
export const structureActions = {
  deleteSelection,
  nudge,
  /** X: flip door swing. */
  flipSwing: ({ store }) => flipDoors(store, 'swing'),
  /** Shift+X: flip door hinge. */
  flipHinge: ({ store }) => flipDoors(store, 'hinge'),
} as const satisfies Record<string, ActionRun>;
