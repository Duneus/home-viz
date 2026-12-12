import type { Vec2 } from '@hvm/domain';
import type { AppStoreApi, Selection } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/**
 * Generic marquee. It is not a document gesture (no history step, no `store.gesture`): it only shows the rubber band
 * through `toolOverlay` and, on commit, sets the selection the caller's filter returns for the world rectangle
 * (Plan setup: walls/openings, Furnish: items). Shift-additive behaviour lives in that filter.
 */
export function beginMarquee(
  store: AppStoreApi,
  startWorld: Vec2,
  select: (a: Vec2, b: Vec2) => Selection,
  start: GesturePointer,
): GestureController {
  let end = start.world;
  const showBand = () => store.getState().setOverlay({ kind: 'marquee', a: startWorld, b: end });
  const clearBand = () => {
    if (store.getState().toolOverlay?.kind === 'marquee') store.getState().setOverlay(null);
  };
  showBand();
  return {
    move(p) {
      end = p.world;
      showBand();
    },
    commit() {
      clearBand();
      store.getState().setSelection(select(startWorld, end));
    },
    cancel: clearBand,
  };
}
