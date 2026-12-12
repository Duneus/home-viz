import fs from 'node:fs';
import type { Db } from './db/connection';
import { BUCKETS, type DataDir } from './storage/files';

export interface GcReport {
  /** Model assets deleted because neither a library item nor any placement references them. */
  modelAssetsDeleted: number;
  /** Files in plans/, models/, thumbs/ that no row refers to; left untouched. */
  orphanFiles: number;
}

interface AssetRow {
  id: string;
  file: string;
  thumbnail_file: string | null;
}

/**
 * Startup GC (R-05a): drops unreferenced model assets with their files, and counts (never deletes) orphan files.
 * tmp/ is emptied by DataDir.prepare().
 */
export function runStartupGc(db: Db, data: DataDir, log: (message: string) => void): GcReport {
  const unreferenced = db
    .prepare(
      `SELECT a.id, a.file, a.thumbnail_file FROM model_assets a
       WHERE a.id NOT IN (SELECT model_asset_id FROM library_items WHERE model_asset_id IS NOT NULL)
         AND a.id NOT IN (
           SELECT json_extract(pl.value, '$.modelAssetId')
           FROM projects p, json_each(p.doc, '$.placements') pl
           WHERE json_extract(pl.value, '$.modelAssetId') IS NOT NULL)`,
    )
    .all() as AssetRow[];

  const remove = db.prepare('DELETE FROM model_assets WHERE id = ?');
  for (const asset of unreferenced) {
    remove.run(asset.id);
    fs.rmSync(data.path('models', asset.file), { force: true });
    if (asset.thumbnail_file) fs.rmSync(data.path('thumbs', asset.thumbnail_file), { force: true });
  }
  if (unreferenced.length > 0) log(`removed ${unreferenced.length} unreferenced model asset(s)`);

  const known: Record<(typeof BUCKETS)[number], Set<string>> = {
    plans: new Set(
      (
        db.prepare('SELECT original_file, raster_file FROM plan_files').all() as {
          original_file: string;
          raster_file: string;
        }[]
      ).flatMap((r) => [r.original_file, r.raster_file]),
    ),
    models: new Set((db.prepare('SELECT file FROM model_assets').all() as { file: string }[]).map((r) => r.file)),
    thumbs: new Set(
      [
        ...(db.prepare('SELECT thumbnail_file AS f FROM projects').all() as { f: string | null }[]),
        ...(db.prepare('SELECT thumbnail_file AS f FROM model_assets').all() as { f: string | null }[]),
      ].flatMap((r) => (r.f ? [r.f] : [])),
    ),
  };
  let orphanFiles = 0;
  for (const bucket of BUCKETS) {
    for (const name of fs.readdirSync(data.dir(bucket))) if (!known[bucket].has(name)) orphanFiles++;
  }
  if (orphanFiles > 0) log(`${orphanFiles} orphan file(s) left untouched in ${data.root}`);
  return { modelAssetsDeleted: unreferenced.length, orphanFiles };
}
