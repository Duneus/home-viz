import type { Warning } from '../arrange/collisions';
import { notImplemented } from '../model/errors';
import type { Id, Placement } from '../model/types';

const WP = 'WP-07';

/** Columns per R-65, '#' = 1-based rank by sortIndex, UTF-8 BOM, CRLF, RFC 4180 quoting. */
export const itemsCsv: (args: {
  layoutName: string;
  placements: readonly Placement[];
  warnings: ReadonlyMap<Id, Warning[]>;
  assetNames?: ReadonlyMap<Id, string>;
}) => string = () => notImplemented('itemsCsv', WP);
/** Shared by CSV and 2D legend. */
export const legendNumbering: (placements: readonly Placement[]) => Map<Id, number> = () =>
  notImplemented('legendNumbering', WP);
