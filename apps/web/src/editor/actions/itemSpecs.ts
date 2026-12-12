import type { CatalogEntry, Id, ItemSpec, Placement } from '@hvm/domain';
import { ItemSpecSchema } from '@hvm/shared';

/** What an item dragged from the Items panel carries: a full spec (a snapshot, R-34) and where it came from. */
export interface ItemDragPayload {
  spec: ItemSpec;
  libraryItemId: Id | null;
}

/** MIME type of an item drag; the 2D and 3D drop handlers accept nothing else. */
export const ITEM_DRAG_MIME = 'application/x-hvm-item';

export function specFromCatalog(entry: CatalogEntry): ItemSpec {
  return {
    name: entry.label,
    kind: 'catalog',
    catalogType: entry.type,
    modelAssetId: null,
    widthCm: entry.defaults.widthCm,
    depthCm: entry.defaults.depthCm,
    heightCm: entry.defaults.heightCm,
    elevationCm: 0,
    color: entry.defaultColor,
    collides: entry.collides,
    notes: '',
  };
}

/** The ItemSpec fields of a placement or library item, nothing else (ids and timestamps never leak, R-34). */
export function specOf(item: ItemSpec | Placement): ItemSpec {
  return {
    name: item.name,
    kind: item.kind,
    catalogType: item.catalogType,
    modelAssetId: item.modelAssetId,
    widthCm: item.widthCm,
    depthCm: item.depthCm,
    heightCm: item.heightCm,
    elevationCm: item.elevationCm,
    color: item.color,
    collides: item.collides,
    notes: item.notes,
  };
}

export const encodeItemDrag = (payload: ItemDragPayload): string => JSON.stringify(payload);

/** Parses a drag payload; null for anything that is not a valid item (a foreign drag, a stale or hand-made string). */
export function decodeItemDrag(dataTransfer: Pick<DataTransfer, 'getData'> | null): ItemDragPayload | null {
  if (!dataTransfer) return null;
  let raw: unknown;
  try {
    const text = dataTransfer.getData(ITEM_DRAG_MIME);
    if (!text) return null;
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { spec, libraryItemId } = raw as { spec?: unknown; libraryItemId?: unknown };
  const parsed = ItemSpecSchema.safeParse(spec);
  if (!parsed.success) return null;
  return { spec: parsed.data, libraryItemId: typeof libraryItemId === 'string' ? libraryItemId : null };
}
