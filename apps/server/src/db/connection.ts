import Database from 'better-sqlite3';

export type Db = Database.Database;

/** The database cannot be used; never deleted or recreated (R-03). main.ts prints the message and exits 1. */
export class DatabaseError extends Error {
  constructor(
    public readonly dbPath: string,
    reason: unknown,
  ) {
    super(`Database error at ${dbPath}: ${reason instanceof Error ? reason.message : String(reason)}`);
    this.name = 'DatabaseError';
  }
}

/** Opens `dbPath` with the pragmas of A§8.3 and refuses a database that fails `PRAGMA quick_check`. */
export function openDatabase(dbPath: string): Db {
  let db: Db | null = null;
  try {
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    const check = db.pragma('quick_check', { simple: true });
    if (check !== 'ok') throw new Error(`integrity check failed: ${String(check)}`);
    return db;
  } catch (e) {
    db?.close();
    throw new DatabaseError(dbPath, e);
  }
}
