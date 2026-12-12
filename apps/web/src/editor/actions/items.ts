import {
  deletePlacements,
  duplicatePlacements,
  type Id,
  type Placement,
  type ProjectDoc,
  rotatePlacements,
  setPoses,
  updatePlacements,
} from '@hvm/domain';
import { reportActionError } from '../../store/errors';
import type { AppStoreApi } from '../../store/store';
import { newId } from './placeItem';
import type { ActionContext, ActionRun } from './types';

/** The selected placements that still exist, in draw order. Empty unless the selection is items. */
function selectedPlacements(store: AppStoreApi): Placement[] {
  const s = store.getState();
  if (s.selection.kind !== 'items' || s.selection.placementIds.length === 0) return [];
  const ids = new Set(s.selection.placementIds);
  return Object.values(s.doc.placements)
    .filter((p) => ids.has(p.id))
    .sort((a, b) => a.sortIndex - b.sortIndex);
}

const tell = (store: AppStoreApi, text: string): void => {
  if (!store.getState().toasts.some((t) => t.text === text)) store.getState().pushToast({ kind: 'info', text });
};

const LOCKED_TEXT = 'Locked items cannot be moved or rotated. Press L to unlock.';

/** Runs `op` as one history step; a refused op becomes a toast instead of an exception. */
function exec({ store }: ActionContext, label: string, op: (d: ProjectDoc) => void, mergeKey?: string): boolean {
  try {
    store.getState().execute(label, op, mergeKey ? { mergeKey } : undefined);
    return true;
  } catch (e) {
    reportActionError(store, e);
    return false;
  }
}

/** Actions for `selection.kind === 'items'` (placements). The registry dispatches here. */
export const itemActions = {
  /** Delete / Backspace. Locked items can be deleted: the lock only stops moving and rotating. */
  deleteSelection(ctx) {
    const items = selectedPlacements(ctx.store);
    if (items.length === 0) return;
    const ids = items.map((p) => p.id);
    exec(ctx, items.length === 1 ? `Delete ${items[0]?.name}` : `Delete ${items.length} items`, (d) =>
      deletePlacements(d, ids),
    );
  },

  /** Mod+D: copies 20 cm to the lower right, on top, unlocked, with a new lineage (R-33, R-60); the copies get selected. */
  duplicate(ctx) {
    const items = selectedPlacements(ctx.store);
    if (items.length === 0) return;
    const copies = items.map((p) => ({ sourceId: p.id, newId: newId(), newLineageId: newId() }));
    const label = items.length === 1 ? `Duplicate ${items[0]?.name}` : `Duplicate ${items.length} items`;
    if (exec(ctx, label, (d) => duplicatePlacements(d, copies))) {
      ctx.store.getState().setSelection({ kind: 'items', placementIds: copies.map((c) => c.newId) });
    }
  },

  /** R: +90 degrees clockwise about the footprint centre (a group about its bounding-box centre, R-39). */
  rotateCw: (ctx) => rotateSelection(ctx, 90),
  /** Shift+R */
  rotateCcw: (ctx) => rotateSelection(ctx, -90),

  /** Arrows (1 cm) and Shift+Arrows (10 cm); one history step per burst (R-05d). */
  nudge(ctx, args) {
    const items = selectedPlacements(ctx.store);
    if (items.length === 0 || !args) return;
    const movable = items.filter((p) => !p.locked);
    if (movable.length === 0) {
      tell(ctx.store, LOCKED_TEXT);
      return;
    }
    const dx = args.dx * args.stepCm;
    const dy = args.dy * args.stepCm;
    const ids = movable.map((p) => p.id).sort();
    exec(
      ctx,
      movable.length === 1 ? `Move ${movable[0]?.name}` : `Move ${movable.length} items`,
      (d) => {
        const poses: Record<Id, { xCm: number; yCm: number; rotationDeg: number }> = {};
        for (const id of ids) {
          const p = d.placements[id];
          if (p) poses[id] = { xCm: p.xCm + dx, yCm: p.yCm + dy, rotationDeg: p.rotationDeg };
        }
        setPoses(d, poses);
      },
      `nudge:${ids.join(',')}`,
    );
  },

  /** L: lock everything selected, or unlock when everything already is. */
  toggleLock(ctx) {
    const items = selectedPlacements(ctx.store);
    if (items.length === 0) return;
    const lock = items.some((p) => !p.locked);
    const patches = Object.fromEntries(items.filter((p) => p.locked !== lock).map((p) => [p.id, { locked: lock }]));
    exec(ctx, lock ? 'Lock' : 'Unlock', (d) => updatePlacements(d, patches));
  },
} as const satisfies Record<string, ActionRun>;

function rotateSelection(ctx: ActionContext, deltaDeg: number): void {
  const items = selectedPlacements(ctx.store);
  if (items.length === 0) return;
  const movable = items.filter((p) => !p.locked);
  if (movable.length === 0) {
    tell(ctx.store, LOCKED_TEXT);
    return;
  }
  const ids = items.map((p) => p.id);
  exec(ctx, 'Rotate', (d) => rotatePlacements(d, ids, deltaDeg, 'group'));
}
