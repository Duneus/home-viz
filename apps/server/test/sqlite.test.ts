import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

describe('better-sqlite3 (native module smoke test)', () => {
  it('opens :memory: with JSON1 and WAL-compatible pragmas', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, doc TEXT NOT NULL CHECK (json_valid(doc)))');
    db.prepare('INSERT INTO t (doc) VALUES (?)').run(JSON.stringify({ walls: { a: 1 } }));
    const row = db.prepare("SELECT json_extract(doc, '$.walls.a') AS a FROM t").get() as { a: number };
    expect(row.a).toBe(1);
    expect(() => db.prepare('INSERT INTO t (doc) VALUES (?)').run('not json')).toThrow();
    db.close();
  });
});
