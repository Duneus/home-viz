import type { CatalogType, ItemKind, ItemSpec } from '@hvm/domain';
import type { LibraryItemDto, LibraryItemPatch, LibraryUsageResponse } from '@hvm/shared';
import type { Db } from '../db/connection';
import { modelThumbnailUrl } from './models';

interface LibraryRow {
  id: string;
  name: string;
  kind: ItemKind;
  catalog_type: CatalogType | null;
  model_asset_id: string | null;
  width_cm: number;
  depth_cm: number;
  height_cm: number;
  elevation_cm: number;
  color: string;
  collides: number;
  notes: string;
  created_at: string;
  updated_at: string;
  asset_thumbnail: string | null;
}

const SELECT = `SELECT l.*, a.thumbnail_file AS asset_thumbnail
  FROM library_items l LEFT JOIN model_assets a ON a.id = l.model_asset_id`;

function dto(row: LibraryRow): LibraryItemDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    catalogType: row.catalog_type,
    modelAssetId: row.model_asset_id,
    widthCm: row.width_cm,
    depthCm: row.depth_cm,
    heightCm: row.height_cm,
    elevationCm: row.elevation_cm,
    color: row.color,
    collides: row.collides === 1,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    thumbnailUrl: row.kind === 'model' ? modelThumbnailUrl(row.asset_thumbnail) : null,
  };
}

/** `q` is a case-insensitive substring of the name. */
export function listLibrary(db: Db, filter: { q?: string; kind?: ItemKind }): LibraryItemDto[] {
  const where: string[] = [];
  const args: string[] = [];
  if (filter.q) {
    where.push("l.name LIKE ? ESCAPE '\\'");
    args.push(`%${filter.q.replace(/[\\%_]/g, '\\$&')}%`);
  }
  if (filter.kind) {
    where.push('l.kind = ?');
    args.push(filter.kind);
  }
  const clause = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = db.prepare(`${SELECT}${clause} ORDER BY l.name COLLATE NOCASE, l.created_at, l.id`).all(...args);
  return (rows as LibraryRow[]).map(dto);
}

export function getLibraryItem(db: Db, id: string): LibraryItemDto | null {
  const row = db.prepare(`${SELECT} WHERE l.id = ?`).get(id) as LibraryRow | undefined;
  return row ? dto(row) : null;
}

export function insertLibraryItem(db: Db, id: string, spec: ItemSpec, now: string): void {
  db.prepare(
    `INSERT INTO library_items (id, name, kind, catalog_type, model_asset_id, width_cm, depth_cm, height_cm,
       elevation_cm, color, collides, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    spec.name,
    spec.kind,
    spec.catalogType,
    spec.modelAssetId,
    spec.widthCm,
    spec.depthCm,
    spec.heightCm,
    spec.elevationCm,
    spec.color,
    spec.collides ? 1 : 0,
    spec.notes,
    now,
    now,
  );
}

const PATCH_COLUMNS: Readonly<Record<keyof LibraryItemPatch, string>> = {
  name: 'name',
  widthCm: 'width_cm',
  depthCm: 'depth_cm',
  heightCm: 'height_cm',
  elevationCm: 'elevation_cm',
  color: 'color',
  collides: 'collides',
  notes: 'notes',
};

export function patchLibraryItem(db: Db, id: string, patch: LibraryItemPatch, now: string): boolean {
  const sets: string[] = ['updated_at = ?'];
  const args: (string | number)[] = [now];
  for (const key of Object.keys(PATCH_COLUMNS) as (keyof LibraryItemPatch)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    sets.push(`${PATCH_COLUMNS[key]} = ?`);
    args.push(typeof value === 'boolean' ? (value ? 1 : 0) : value);
  }
  return db.prepare(`UPDATE library_items SET ${sets.join(', ')} WHERE id = ?`).run(...args, id).changes > 0;
}

export function deleteLibraryItem(db: Db, id: string): boolean {
  return db.prepare('DELETE FROM library_items WHERE id = ?').run(id).changes > 0;
}

/** R-34 manager warning: how many placements (in how many projects) came from this library item. */
export function libraryUsage(db: Db, id: string): LibraryUsageResponse {
  return db
    .prepare(
      `SELECT COUNT(*) AS placements, COUNT(DISTINCT p.id) AS projects
       FROM projects p, json_each(p.doc, '$.placements') pl
       WHERE json_extract(pl.value, '$.libraryItemId') = ?`,
    )
    .get(id) as LibraryUsageResponse;
}
