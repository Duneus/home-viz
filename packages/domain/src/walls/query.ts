import { notImplemented } from '../model/errors';
import type { Id, Wall } from '../model/types';
import type { WallGeometry } from './geometry';

export interface ClearSpan {
  startCm: number;
  endCm: number;
}

export const clearSpan: (geo: WallGeometry, wallId: Id) => ClearSpan = () => notImplemented('clearSpan', 'WP-01');
/** Local variant for ops on drafts: looks only at walls joined/hosting at this wall's ends. Same result as clearSpan. */
export const clearSpanOf: (walls: Record<Id, Wall>, wallId: Id) => ClearSpan = () =>
  notImplemented('clearSpanOf', 'WP-01');
