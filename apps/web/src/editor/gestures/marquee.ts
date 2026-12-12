import { notImplemented, type Vec2 } from '@hvm/domain';
import type { AppStoreApi, Selection } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/** WP-10b: generic marquee; the caller supplies the filter that turns the world rectangle into a Selection. */
export const beginMarquee: (
  store: AppStoreApi,
  startWorld: Vec2,
  select: (a: Vec2, b: Vec2) => Selection,
  start: GesturePointer,
) => GestureController = () => notImplemented('beginMarquee', 'WP-10b');
