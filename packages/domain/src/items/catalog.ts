import { DomainError } from '../model/errors';
import type { CatalogType, HexColor } from '../model/types';

export interface CatalogEntry {
  type: CatalogType;
  label: string;
  defaults: { widthCm: number; depthCm: number; heightCm: number }; // §3.7 R-30 table
  defaultColor: HexColor;
  collides: boolean; // rug: false
}

const entry = (
  type: CatalogType,
  label: string,
  widthCm: number,
  depthCm: number,
  heightCm: number,
  defaultColor: HexColor,
  collides = true,
): CatalogEntry => ({ type, label, defaults: { widthCm, depthCm, heightCm }, defaultColor, collides });

/** The 19 built-in types of R-30, in Items-panel order (bedroom, living, dining/work, kitchen, bathroom, decor). */
export const CATALOG: readonly CatalogEntry[] = [
  entry('double-bed', 'Double bed', 160, 200, 100, '#8aa4c8'),
  entry('single-bed', 'Single bed', 90, 200, 100, '#9db8d6'),
  entry('sofa', 'Sofa', 200, 90, 85, '#7a8c99'),
  entry('armchair', 'Armchair', 80, 85, 85, '#a08a72'),
  entry('wardrobe', 'Wardrobe', 100, 60, 200, '#b9a07c'),
  entry('chest-of-drawers', 'Chest of drawers', 80, 45, 90, '#c2a882'),
  entry('bookshelf', 'Bookshelf', 80, 30, 180, '#a98b64'),
  entry('tv-stand', 'TV stand', 160, 40, 50, '#6d6259'),
  entry('dining-table', 'Dining table', 160, 90, 75, '#c9a574'),
  entry('chair', 'Chair', 45, 50, 90, '#b08968'),
  entry('desk', 'Desk', 120, 60, 75, '#caa97b'),
  entry('fridge', 'Fridge', 60, 65, 185, '#dfe3e6'),
  entry('kitchen-cabinet', 'Kitchen cabinet', 60, 60, 90, '#e4dccb'),
  entry('washing-machine', 'Washing machine', 60, 60, 85, '#e8ebed'),
  entry('bathtub', 'Bathtub', 170, 75, 55, '#f1f3f4'),
  entry('toilet', 'Toilet', 38, 70, 80, '#f4f4f2'),
  entry('wash-basin', 'Wash basin', 60, 45, 85, '#eef0f1'),
  entry('rug', 'Rug', 200, 140, 1, '#b5524f', false),
  entry('plant', 'Plant', 40, 40, 120, '#5f9a5b'),
];

const BY_TYPE: ReadonlyMap<CatalogType, CatalogEntry> = new Map(CATALOG.map((e) => [e.type, e]));

export function catalogEntry(type: CatalogType): CatalogEntry {
  const found = BY_TYPE.get(type);
  if (!found) throw new DomainError('INVALID_ARGUMENT', `unknown catalog type: ${String(type)}`);
  return found;
}
