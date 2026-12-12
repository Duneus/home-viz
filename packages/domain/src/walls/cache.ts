import type { Id, Opening, Wall } from '../model/types';
import { computeWallGeometry, type WallGeometry } from './geometry';

const cache = new WeakMap<Record<Id, Wall>, WeakMap<Record<Id, Opening>, WallGeometry>>();

/**
 * Memoized in a WeakMap keyed by (walls, openings) identity, so the document, a gesture preview and the
 * detection proposal each keep their own entry. Use this in UI code. Identity keys mean the records must not be
 * mutated after the first call (immer-produced snapshots never are; never use this on a draft).
 */
export function wallGeometryCached(walls: Record<Id, Wall>, openings: Record<Id, Opening>): WallGeometry {
  let inner = cache.get(walls);
  if (!inner) {
    inner = new WeakMap();
    cache.set(walls, inner);
  }
  let geo = inner.get(openings);
  if (!geo) {
    geo = computeWallGeometry(walls, openings);
    inner.set(openings, geo);
  }
  return geo;
}
