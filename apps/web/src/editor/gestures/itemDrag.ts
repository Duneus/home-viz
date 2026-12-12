import {
  DomainError,
  type Id,
  type Placement,
  type Pose,
  type ProjectDoc,
  rotatePlacements,
  setPoses,
} from '@hvm/domain';
import { produce } from 'immer';
import type { AppStoreApi } from '../../store/store';
import { beginArrangeSession } from './arrange';
import type { GestureController, GesturePointer } from './types';

export interface ItemDragController extends GestureController {
  /** R / Shift+R while dragging (A§7.3): the drag gains a quarter turn, about the dragged group's bounding-box centre. */
  rotate(deltaDeg: 90 | -90): void;
}

/** Drags are rounded to 0.1 cm so positions stay readable in the inspector. */
const round1 = (v: number): number => Math.round(v * 10) / 10;

const INERT: ItemDragController = { move() {}, commit() {}, cancel() {}, rotate() {} };

/**
 * Moves the selected items with snapping, collision warnings and distance feedback (R-42..R-51, A§7.3). Each frame
 * starts from the UNSNAPPED proposal (start pose + the pointer's offset, plus any R / Shift+R quarter turns), so a
 * snap never sticks; the op is absolute ("these items at these poses"), so preview and commit are identical. Locked
 * items stay where they are (R-40). Alt (or the Snap switch off) disables snapping. Used by the 2D select tool and by
 * the 3D floor drag (WP-50), whose `GesturePointer.toleranceCm` is the snap tolerance in cm (R-42).
 */
export function beginItemDrag(
  store: AppStoreApi,
  placementIds: readonly Id[],
  grabWorld: { x: number; y: number },
  start: GesturePointer,
): ItemDragController {
  const doc = store.getState().doc;
  const movable = placementIds.map((id) => doc.placements[id]).filter((p): p is Placement => !!p && !p.locked);
  if (movable.length === 0) return INERT;

  const ids = movable.map((p) => p.id);
  const label = movable.length === 1 ? `Move ${movable[0]?.name}` : `Move ${movable.length} items`;
  store.getState().beginGesture({ kind: 'item-drag', label, subjectIds: ids });
  const session = beginArrangeSession(store, movable);

  let pointer: GesturePointer = start;
  let quarterTurns = 0;

  /** Poses before snapping; null when the domain refuses the turn (the last valid preview stays). */
  const propose = (): Record<Id, Pose> | null => {
    const dx = round1(pointer.world.x - grabWorld.x);
    const dy = round1(pointer.world.y - grabWorld.y);
    const poses: Record<Id, Pose> = {};
    for (const p of movable) poses[p.id] = { xCm: p.xCm + dx, yCm: p.yCm + dy, rotationDeg: p.rotationDeg };
    if (quarterTurns === 0) return poses;
    try {
      const turned = produce(doc, (draft) => {
        setPoses(draft as ProjectDoc, poses);
        rotatePlacements(draft as ProjectDoc, ids, quarterTurns * 90, 'group');
      });
      for (const id of ids) {
        const p = turned.placements[id];
        if (p) poses[id] = { xCm: p.xCm, yCm: p.yCm, rotationDeg: p.rotationDeg };
      }
      return poses;
    } catch (e) {
      if (e instanceof DomainError) return null;
      throw e;
    }
  };

  const update = (): void => {
    const proposed = propose();
    if (!proposed) return;
    const result = session.evaluate(proposed, {
      toleranceCm: pointer.toleranceCm,
      alt: pointer.alt,
      snap: true,
    });
    store.getState().updateGesture((d) => setPoses(d, result.poses), {
      sourceView: pointer.sourceView,
      snap: result.snap,
      clearances: result.clearances,
      warnings: result.warnings,
    });
  };
  update();

  return {
    move(p) {
      pointer = p;
      update();
    },
    rotate(deltaDeg) {
      quarterTurns += deltaDeg / 90;
      update();
    },
    commit: () => store.getState().commitGesture(),
    cancel: () => store.getState().cancelGesture(),
  };
}
