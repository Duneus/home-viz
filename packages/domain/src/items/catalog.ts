import { notImplemented } from '../model/errors';
import type { CatalogType, HexColor } from '../model/types';

export interface CatalogEntry {
  type: CatalogType;
  label: string;
  defaults: { widthCm: number; depthCm: number; heightCm: number }; // §3.7 R-30 table
  defaultColor: HexColor;
  collides: boolean; // rug: false
}

/** WP-05 fills this with the 19 entries of the R-30 table. Empty until then. */
export const CATALOG: readonly CatalogEntry[] = [];

export const catalogEntry: (type: CatalogType) => CatalogEntry = () => notImplemented('catalogEntry', 'WP-05');
