import { DatabaseError, type Db } from './connection';
import { MIGRATIONS } from './migrations';

export interface Migration {
  id: number;
  name: string;
  up(db: Db): void;
}

function appliedIds(db: Db): Set<number> {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get();
  if (!table) return new Set();
  return new Set((db.prepare('SELECT id FROM schema_migrations').all() as { id: number }[]).map((r) => r.id));
}

/**
 * Applies pending migrations, each in its own transaction. When the database already holds applied migrations, it is
 * backed up to `<dbPath>.bak-<timestamp>` first. A failure rolls back that migration and throws a DatabaseError.
 */
export async function migrate(
  db: Db,
  dbPath: string,
  migrations: readonly Migration[] = MIGRATIONS,
  log: (message: string) => void = () => {},
): Promise<void> {
  try {
    const applied = appliedIds(db);
    const pending = migrations.filter((m) => !applied.has(m.id)).sort((a, b) => a.id - b.id);
    if (pending.length === 0) return;
    if (applied.size > 0) {
      const backup = `${dbPath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      await db.backup(backup);
      log(`database backed up to ${backup}`);
    }
    for (const m of pending) {
      db.transaction(() => {
        m.up(db);
        db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(
          m.id,
          m.name,
          new Date().toISOString(),
        );
      })();
      log(`applied migration ${String(m.id).padStart(3, '0')}_${m.name}`);
    }
  } catch (e) {
    throw e instanceof DatabaseError ? e : new DatabaseError(dbPath, e);
  }
}
