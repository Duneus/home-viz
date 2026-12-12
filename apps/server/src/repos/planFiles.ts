import { type PlanFileDto, type PlanMime, routes } from '@hvm/shared';
import type { Db } from '../db/connection';

export interface PlanFileRow {
  id: string;
  project_id: string;
  original_name: string;
  original_file: string;
  mime: PlanMime;
  size_bytes: number;
  sha256: string;
  raster_file: string;
  width_px: number;
  height_px: number;
  original_width_px: number;
  original_height_px: number;
  pdf_page_count: number | null;
  downscaled: number;
  created_at: string;
}

export function getPlanByProject(db: Db, projectId: string): PlanFileRow | null {
  return (
    (db.prepare('SELECT * FROM plan_files WHERE project_id = ?').get(projectId) as PlanFileRow | undefined) ?? null
  );
}

/** True while the project's stored document has no calibration, i.e. nothing is anchored to the plan yet (R-14). */
export function isUncalibrated(db: Db, projectId: string): boolean {
  const row = db
    .prepare("SELECT json_extract(doc, '$.calibration') AS cal FROM projects WHERE id = ?")
    .get(projectId) as { cal: string | null } | undefined;
  return row !== undefined && row.cal === null;
}

/** Removes the plan record; returns its file names so the caller can unlink them after the transaction. */
export function deletePlan(db: Db, projectId: string): { original_file: string; raster_file: string } | null {
  const row = db.prepare('SELECT original_file, raster_file FROM plan_files WHERE project_id = ?').get(projectId) as
    | { original_file: string; raster_file: string }
    | undefined;
  if (!row) return null;
  db.prepare('DELETE FROM plan_files WHERE project_id = ?').run(projectId);
  return row;
}

export function insertPlan(db: Db, p: Omit<PlanFileRow, 'created_at'> & { created_at: string }): void {
  db.prepare(
    `INSERT INTO plan_files (id, project_id, original_name, original_file, mime, size_bytes, sha256, raster_file,
       width_px, height_px, original_width_px, original_height_px, pdf_page_count, downscaled, created_at)
     VALUES (@id, @project_id, @original_name, @original_file, @mime, @size_bytes, @sha256, @raster_file,
       @width_px, @height_px, @original_width_px, @original_height_px, @pdf_page_count, @downscaled, @created_at)`,
  ).run(p);
}

export function planDto(row: PlanFileRow): PlanFileDto {
  return {
    id: row.id,
    originalName: row.original_name,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    originalUrl: routes.file('plans', row.original_file),
    rasterUrl: routes.file('plans', row.raster_file),
    widthPx: row.width_px,
    heightPx: row.height_px,
    originalWidthPx: row.original_width_px,
    originalHeightPx: row.original_height_px,
    pdfPageCount: row.pdf_page_count,
    downscaled: row.downscaled === 1,
  };
}
