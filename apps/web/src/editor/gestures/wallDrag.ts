import { type EndRef, type Id, notImplemented } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/** WP-20: endpoint drag (stretches neighbours; Alt detaches) and wall-body drag (§2.1d). */
export const beginWallDrag: (
  store: AppStoreApi,
  target: { kind: 'endpoint'; ref: EndRef } | { kind: 'body'; wallIds: readonly Id[] },
  start: GesturePointer,
) => GestureController = () => notImplemented('beginWallDrag', 'WP-20');
