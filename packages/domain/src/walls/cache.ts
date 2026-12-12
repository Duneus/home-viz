import { notImplemented } from '../model/errors';
import type { Id, Opening, Wall } from '../model/types';
import type { WallGeometry } from './geometry';

/**
 * Memoized in a WeakMap keyed by (walls, openings) identity, so the document, a gesture preview and the
 * detection proposal each keep their own entry. Use this in UI code.
 */
export const wallGeometryCached: (walls: Record<Id, Wall>, openings: Record<Id, Opening>) => WallGeometry = () =>
  notImplemented('wallGeometryCached', 'WP-01');
