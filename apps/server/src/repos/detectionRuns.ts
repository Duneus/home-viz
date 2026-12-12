import type { DetectionRunInput } from '@hvm/shared';
import type { Db } from '../db/connection';

export function insertDetectionRun(db: Db, id: string, projectId: string, run: DetectionRunInput, now: string): void {
  db.prepare(
    `INSERT INTO detection_runs (id, project_id, params, outcome, coverage, duration_ms, wall_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    JSON.stringify(run.params),
    run.outcome,
    run.coverage,
    Math.round(run.durationMs),
    run.wallCount,
    now,
  );
}
