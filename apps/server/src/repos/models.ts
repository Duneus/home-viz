import type { Quat, Vec3 } from '@hvm/domain';
import type { ModelAssetDto } from '@hvm/shared';
import { routes } from '@hvm/shared';
import type { Db } from '../db/connection';

export interface ModelAssetRow {
  id: string;
  original_name: string;
  file: string;
  format: 'glb' | 'gltf';
  size_bytes: number;
  sha256: string;
  orientation: string;
  oriented_bbox_m: string;
  triangle_count: number;
  thumbnail_file: string | null;
  created_at: string;
}

export function insertModelAsset(db: Db, row: ModelAssetRow): void {
  db.prepare(
    `INSERT INTO model_assets (id, original_name, file, format, size_bytes, sha256, orientation, oriented_bbox_m,
       triangle_count, thumbnail_file, created_at)
     VALUES (@id, @original_name, @file, @format, @size_bytes, @sha256, @orientation, @oriented_bbox_m,
       @triangle_count, @thumbnail_file, @created_at)`,
  ).run(row);
}

export function getModelAsset(db: Db, id: string): ModelAssetRow | null {
  return (db.prepare('SELECT * FROM model_assets WHERE id = ?').get(id) as ModelAssetRow | undefined) ?? null;
}

/** Unknown ids are omitted. */
export function getModelAssets(db: Db, ids: readonly string[]): ModelAssetRow[] {
  if (ids.length === 0) return [];
  const marks = ids.map(() => '?').join(',');
  return db
    .prepare(`SELECT * FROM model_assets WHERE id IN (${marks}) ORDER BY created_at, id`)
    .all(...ids) as ModelAssetRow[];
}

export function modelThumbnailUrl(file: string | null): string | null {
  return file ? routes.file('thumbs', file) : null;
}

export function modelAssetDto(row: ModelAssetRow): ModelAssetDto {
  return {
    id: row.id,
    originalName: row.original_name,
    format: row.format,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    orientation: JSON.parse(row.orientation) as Quat,
    orientedBBoxM: JSON.parse(row.oriented_bbox_m) as { min: Vec3; max: Vec3 },
    triangleCount: row.triangle_count,
    createdAt: row.created_at,
    fileUrl: routes.file('models', row.file),
    thumbnailUrl: modelThumbnailUrl(row.thumbnail_file),
  };
}
