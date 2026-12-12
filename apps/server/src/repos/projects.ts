import { DOC_SCHEMA_VERSION, DomainError, migrateDoc, type ProjectDoc, type ViewState } from '@hvm/domain';
import { type ProjectSummary, routes } from '@hvm/shared';
import type { Db } from '../db/connection';
import { AppError } from '../errors';

export interface ProjectRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  doc: string;
  doc_schema_version: number;
  rev: number;
  view_state: string | null;
  thumbnail_file: string | null;
}

interface SummaryRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  thumbnail_file: string | null;
  has_plan: number;
}

const SUMMARY_COLUMNS = `p.id, p.name, p.created_at, p.updated_at, p.thumbnail_file,
  EXISTS (SELECT 1 FROM plan_files f WHERE f.project_id = p.id) AS has_plan`;

function summaryOf(row: SummaryRow): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    thumbnailUrl: row.thumbnail_file ? routes.file('thumbs', row.thumbnail_file) : null,
    hasPlan: row.has_plan === 1,
  };
}

export function listProjects(db: Db): ProjectSummary[] {
  const rows = db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM projects p ORDER BY p.updated_at DESC, p.created_at DESC`)
    .all() as SummaryRow[];
  return rows.map(summaryOf);
}

export function getProjectSummary(db: Db, id: string): ProjectSummary | null {
  const row = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM projects p WHERE p.id = ?`).get(id) as SummaryRow | undefined;
  return row ? summaryOf(row) : null;
}

export function getProjectRow(db: Db, id: string): ProjectRow | null {
  return (db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined) ?? null;
}

export function projectExists(db: Db, id: string): boolean {
  return db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id) !== undefined;
}

export function insertProject(db: Db, p: { id: string; name: string; doc: ProjectDoc; now: string }): void {
  db.prepare(
    `INSERT INTO projects (id, name, created_at, updated_at, doc, doc_schema_version, rev)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
  ).run(p.id, p.name, p.now, p.now, JSON.stringify(p.doc), DOC_SCHEMA_VERSION);
}

export function renameProject(db: Db, id: string, name: string, now: string): boolean {
  return db.prepare('UPDATE projects SET name = ?, updated_at = ? WHERE id = ?').run(name, now, id).changes > 0;
}

/** Deletes the project row (cascading) and returns the file names to unlink, or null when it did not exist. */
export function deleteProject(db: Db, id: string): { thumbnail: string | null; planFiles: string[] } | null {
  return db.transaction(() => {
    const row = db.prepare('SELECT thumbnail_file FROM projects WHERE id = ?').get(id) as
      | { thumbnail_file: string | null }
      | undefined;
    if (!row) return null;
    const plan = db.prepare('SELECT original_file, raster_file FROM plan_files WHERE project_id = ?').get(id) as
      | { original_file: string; raster_file: string }
      | undefined;
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    return {
      thumbnail: row.thumbnail_file,
      planFiles: plan ? [...new Set([plan.original_file, plan.raster_file])] : [],
    };
  })();
}

/** Last write wins: always writes, bumps `rev`. `overwroteNewer` is true when the client's base revision was stale. */
export function saveDoc(
  db: Db,
  id: string,
  doc: ProjectDoc,
  baseRev: number,
  now: string,
): { rev: number; overwroteNewer: boolean } | null {
  return db.transaction(() => {
    const row = db.prepare('SELECT rev FROM projects WHERE id = ?').get(id) as { rev: number } | undefined;
    if (!row) return null;
    const rev = row.rev + 1;
    db.prepare('UPDATE projects SET doc = ?, doc_schema_version = ?, rev = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(doc),
      DOC_SCHEMA_VERSION,
      rev,
      now,
      id,
    );
    return { rev, overwroteNewer: baseRev !== row.rev };
  })();
}

/** Does not bump `updated_at` (view state is not a document change). */
export function saveViewState(db: Db, id: string, viewState: ViewState): boolean {
  return db.prepare('UPDATE projects SET view_state = ? WHERE id = ?').run(JSON.stringify(viewState), id).changes > 0;
}

/** Parses and (lazily) migrates the stored document; the next save writes the migrated form back. */
export function loadDoc(row: ProjectRow): ProjectDoc {
  try {
    return migrateDoc(JSON.parse(row.doc));
  } catch (e) {
    if (e instanceof DomainError && e.code === 'DOC_TOO_NEW') {
      throw new AppError('INTERNAL', `${e.message}. Update the app to open this project.`);
    }
    throw e;
  }
}

export function loadViewState(row: ProjectRow): ViewState | null {
  return row.view_state ? (JSON.parse(row.view_state) as ViewState) : null;
}

export function referencedModelAssetIds(doc: ProjectDoc): string[] {
  const ids = new Set<string>();
  for (const placement of Object.values(doc.placements)) {
    if (placement.modelAssetId) ids.add(placement.modelAssetId);
  }
  return [...ids];
}
