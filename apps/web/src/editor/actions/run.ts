import { reportActionError } from '../../store/errors';
import type { AppStoreApi } from '../../store/store';
import { actionAvailability, availabilityInput } from '../availability';
import { ACTIONS } from './registry';
import type { ActionId } from './types';

/**
 * Runs an action from a button or menu, the way the keyboard dispatcher does: refused with an explanatory toast
 * when unavailable, `DomainError`s become toasts. A work package that has not landed yet (its action still throws
 * "not implemented") also ends in a toast instead of a silent click.
 */
export function runAction(store: AppStoreApi, id: ActionId): void {
  const s = store.getState();
  const availability = actionAvailability(availabilityInput(s), id);
  if (!availability.enabled) {
    if (availability.reason) s.pushToast({ kind: 'info', text: availability.reason });
    return;
  }
  try {
    ACTIONS[id].run({ store });
  } catch (e) {
    if (!reportActionError(store, e))
      s.pushToast({ kind: 'error', text: `${ACTIONS[id].label} is not available yet.` });
  }
}
