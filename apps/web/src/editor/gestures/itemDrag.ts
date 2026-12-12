import { type Id, notImplemented, type Vec2 } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/**
 * WP-30 (plain move), transferred to WP-40 in Phase 5 (snapping, collisions, clearances). Used by the 2D select
 * tool and by the 3D floor drag (WP-50).
 */
export const beginItemDrag: (
  store: AppStoreApi,
  placementIds: readonly Id[],
  grabWorld: Vec2,
  start: GesturePointer,
) => GestureController = () => notImplemented('beginItemDrag', 'WP-30');
