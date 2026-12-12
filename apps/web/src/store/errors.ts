import { DomainError, type DomainErrorCode } from '@hvm/domain';
import type { AppStoreApi } from './store';

const FRIENDLY: Record<DomainErrorCode, string> = {
  DEGENERATE_WALL: 'That wall would be too short',
  NO_ROOM: 'There is no room for that on this wall',
  OUT_OF_WORLD: 'This would place the plan outside the supported area',
  LAST_LAYOUT: 'A project needs at least one layout',
  NOT_FOUND: 'That object no longer exists',
  INVALID_ARGUMENT: 'That value is not allowed',
  DOC_TOO_NEW: 'This project was saved by a newer version of the app',
};

/**
 * A§7.2: an op that throws `DomainError` produced no step; the action shows a toast. Anything else is a bug and
 * goes to the console. Returns true if it was a `DomainError`.
 */
export function reportActionError(store: AppStoreApi, e: unknown): boolean {
  if (e instanceof DomainError) {
    const text = e.message === e.code ? FRIENDLY[e.code] : e.message;
    store.getState().pushToast({ kind: 'error', text });
    return true;
  }
  console.error(e);
  return false;
}
