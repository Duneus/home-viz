import { type Id, type Placement, type Pose, rotatePlacements, setPoses } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

export interface ItemDragController extends GestureController {
  /** R / Shift+R while dragging (A§7.3): the drag gains a quarter turn, about the dragged group's bounding-box centre. */
  rotate(deltaDeg: 90 | -90): void;
}

/** Drags are rounded to 0.1 cm so positions stay readable in the inspector. */
const round1 = (v: number): number => Math.round(v * 10) / 10;

const INERT: ItemDragController = { move() {}, commit() {}, cancel() {}, rotate() {} };

/**
 * Plain move of the selected items (WP-30; WP-40 takes this file over for snapping, collisions and clearances).
 * The op is absolute ("every item at start pose + the pointer's offset"), so preview and commit are identical
 * (A§7.3). Locked items stay where they are (R-40). Used by the 2D select tool and by the 3D floor drag (WP-50).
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

  let sourceView = start.sourceView;
  let pointer = start.world;
  let quarterTurns = 0;

  const update = (): void => {
    const dx = round1(pointer.x - grabWorld.x);
    const dy = round1(pointer.y - grabWorld.y);
    const poses: Record<Id, Pose> = {};
    for (const p of movable) poses[p.id] = { xCm: p.xCm + dx, yCm: p.yCm + dy, rotationDeg: p.rotationDeg };
    const turn = quarterTurns * 90;
    store.getState().updateGesture(
      (d) => {
        setPoses(d, poses);
        if (turn !== 0) rotatePlacements(d, ids, turn, 'group');
      },
      { sourceView },
    );
  };
  update();

  return {
    move(p) {
      pointer = p.world;
      sourceView = p.sourceView;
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
