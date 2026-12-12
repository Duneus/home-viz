import { notImplemented } from '../model/errors';

/** R-42: clamp(px * cm/px, 2, 30). */
export const snapToleranceCm: (screenPx: number, cmPerScreenPx: number) => number = () =>
  notImplemented('snapToleranceCm', 'WP-07');
