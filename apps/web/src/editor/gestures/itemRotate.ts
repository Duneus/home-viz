import { type Id, notImplemented } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/** WP-30: free rotation with the handle; Shift while rotating = free, otherwise 90-degree steps (R-45). */
export const beginItemRotate: (
  store: AppStoreApi,
  placementIds: readonly Id[],
  start: GesturePointer,
) => GestureController = () => notImplemented('beginItemRotate', 'WP-30');
