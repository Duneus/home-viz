import { type Id, setPoses } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import { beginArrangeSession } from './arrange';
import type { GestureController, GesturePointer } from './types';

/** With Shift held the angle is free (1 degree) but sticks to multiples of 90 within this many degrees (R-45). */
export const SOFT_SNAP_DEG = 2;

const INERT: GestureController = { move() {}, commit() {}, cancel() {} };

const angleOf = (dx: number, dy: number): number => (Math.atan2(dy, dx) * 180) / Math.PI;

/**
 * Rotation shown while dragging the handle. `startDeg` is the item's rotation when the drag began and `swept` how
 * far the pointer has turned about the item's centre since then. Default: 90-degree steps; Shift: 1 degree with a
 * soft snap onto the right angles. Returns [0, 360).
 */
export function dragRotation(startDeg: number, swept: number, free: boolean): number {
  const raw = startDeg + swept;
  const quarter = Math.round(raw / 90) * 90;
  let result = quarter;
  if (free) result = Math.abs(raw - quarter) <= SOFT_SNAP_DEG ? quarter : Math.round(raw);
  const n = result % 360;
  return n < 0 ? n + 360 : n + 0;
}

/**
 * Rotation handle drag (R-45) about the footprint centre, one item. Absolute op, so preview == commit. Unlocked
 * single items only: that is the only case where `hitTest` offers the handle; a locked item gets an inert controller.
 */
export function beginItemRotate(
  store: AppStoreApi,
  placementIds: readonly Id[],
  start: GesturePointer,
): GestureController {
  const id = placementIds[0];
  const item = id === undefined ? undefined : store.getState().doc.placements[id];
  if (!item || item.locked) return INERT;

  const { xCm, yCm, rotationDeg } = item;
  const startAngle = angleOf(start.world.x - xCm, start.world.y - yCm);
  store.getState().beginGesture({ kind: 'item-rotate', label: `Rotate ${item.name}`, subjectIds: [item.id] });
  const session = beginArrangeSession(store, [item]);

  return {
    move(p) {
      const dx = p.world.x - xCm;
      const dy = p.world.y - yCm;
      if (Math.hypot(dx, dy) < 1) return; // on the centre the angle is undefined: keep the last one
      const next = dragRotation(rotationDeg, angleOf(dx, dy) - startAngle, p.shift);
      const pose = { xCm, yCm, rotationDeg: next };
      const { clearances, warnings } = session.evaluate(
        { [item.id]: pose },
        { toleranceCm: 0, alt: true, snap: false },
      );
      store.getState().updateGesture((d) => setPoses(d, { [item.id]: pose }), {
        sourceView: p.sourceView,
        snap: null,
        clearances,
        warnings,
      });
    },
    commit: () => store.getState().commitGesture(),
    cancel: () => store.getState().cancelGesture(),
  };
}
