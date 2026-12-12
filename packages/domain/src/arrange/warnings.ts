import { notImplemented } from '../model/errors';
import type { Id, ProjectDoc } from '../model/types';
import type { WallGeometry } from '../walls/geometry';
import type { Warning } from './collisions';

const WP = 'WP-07';

/** Full pass. */
export const computeLayoutWarnings: (doc: ProjectDoc, layoutId: Id, geometry: WallGeometry) => Warning[] = () =>
  notImplemented('computeLayoutWarnings', WP);
/** item-item warnings are listed on both items. */
export const warningsByPlacement: (ws: readonly Warning[]) => Map<Id, Warning[]> = () =>
  notImplemented('warningsByPlacement', WP);
