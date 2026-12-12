import { type Id, notImplemented } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/** WP-20: move an opening along its wall, or resize it from one end (R-24). */
export const beginOpeningDrag: (
  store: AppStoreApi,
  openingId: Id,
  part: 'body' | 'start' | 'end',
  start: GesturePointer,
) => GestureController = () => notImplemented('beginOpeningDrag', 'WP-20');
