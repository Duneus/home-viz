import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelImportResponse, ProjectBundle } from '@hvm/shared';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, DatabaseError } from '../src/app';
import type { Migration } from '../src/db/migrate';
import { MIGRATIONS } from '../src/db/migrations';
import {
  createProject,
  errorOf,
  glbBytes,
  makeTempDir,
  modelMeta,
  multipart,
  placement,
  pngBytes,
  startServer,
  type TestServer,
  uuid,
  withPlacements,
} from './helpers';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});
async function server(opts: Parameters<typeof startServer>[0] = {}): Promise<TestServer> {
  const s = await startServer(opts);
  cleanup.push(() => s.close());
  return s;
}
function tempDir(): string {
  const dir = makeTempDir();
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe('startup', () => {
  it('creates the data directory tree and binds to 127.0.0.1 only', async () => {
    const dataDir = path.join(tempDir(), 'nested', 'data');
    const app = await buildApp({ dataDir });
    cleanup.push(() => app.close());
    for (const entry of ['plans', 'models', 'thumbs', 'tmp', 'app.db']) {
      expect(fs.existsSync(path.join(dataDir, entry)), entry).toBe(true);
    }
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    expect(address).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
    const port = (address as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(await res.json()).toMatchObject({ ok: true, dataDir });
  });

  it('empties tmp/ left behind by a crashed run', async () => {
    const dataDir = tempDir();
    fs.mkdirSync(path.join(dataDir, 'tmp'));
    fs.writeFileSync(path.join(dataDir, 'tmp', 'x.part'), 'partial');
    const s = await server({ dataDir });
    expect(fs.readdirSync(path.join(s.dataDir, 'tmp'))).toEqual([]);
  });

  it('refuses to start on a corrupt database, names its path and leaves it untouched', async () => {
    const dataDir = tempDir();
    const dbPath = path.join(dataDir, 'app.db');
    const garbage = Buffer.from('this is definitely not a sqlite database '.repeat(40));
    fs.writeFileSync(dbPath, garbage);
    const error = await buildApp({ dataDir }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect((error as Error).message).toContain(`Database error at ${dbPath}`);
    expect(fs.readFileSync(dbPath).equals(garbage)).toBe(true);
  });

  it('main.ts prints the path and exits 1 for a corrupt database', () => {
    const dataDir = tempDir();
    fs.writeFileSync(path.join(dataDir, 'app.db'), 'garbage garbage garbage garbage garbage garbage garbage');
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: { ...process.env, HVM_DATA_DIR: dataDir, HVM_PORT: '0', HVM_LOG_LEVEL: 'silent' },
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(`Database error at ${path.join(dataDir, 'app.db')}`);
  });

  it('refuses to serve a web build that does not exist', async () => {
    await expect(buildApp({ dataDir: tempDir(), serveWebDist: path.join(tempDir(), 'dist') })).rejects.toThrow(
      /not built/,
    );
  });
});

describe('migrations', () => {
  const rows = (dbPath: string, sql: string) => {
    const db = new Database(dbPath, { readonly: true });
    try {
      return db.prepare(sql).all() as Record<string, unknown>[];
    } finally {
      db.close();
    }
  };
  const tables = (dbPath: string) =>
    rows(dbPath, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name);

  it('applies 001_init to a fresh database without a backup, and is idempotent', async () => {
    const dataDir = tempDir();
    const first = await buildApp({ dataDir });
    await first.close();
    const dbPath = path.join(dataDir, 'app.db');
    expect(tables(dbPath)).toEqual(
      expect.arrayContaining([
        'app_settings',
        'detection_runs',
        'library_items',
        'model_assets',
        'plan_files',
        'projects',
        'schema_migrations',
      ]),
    );
    expect(rows(dbPath, 'SELECT id, name FROM schema_migrations')).toEqual([{ id: 1, name: 'init' }]);

    const second = await buildApp({ dataDir });
    await second.close();
    expect(rows(dbPath, 'SELECT id FROM schema_migrations')).toEqual([{ id: 1 }]);
    expect(fs.readdirSync(dataDir).filter((f) => f.includes('.bak-'))).toEqual([]);
  });

  it('uses the pragmas of A§8.3', async () => {
    const s = await server();
    const db = new Database(path.join(s.dataDir, 'app.db'));
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    db.close();
  });

  const second: Migration = {
    id: 2,
    name: 'add_note',
    up: (db) => db.exec('ALTER TABLE projects ADD COLUMN note TEXT'),
  };

  it('backs the database up before applying a pending migration to an existing one', async () => {
    const dataDir = tempDir();
    const s1 = await buildApp({ dataDir });
    await createProject(s1, 'keep me');
    await s1.close();

    const s2 = await buildApp({ dataDir, migrations: [...MIGRATIONS, second] });
    await s2.close();
    const dbPath = path.join(dataDir, 'app.db');
    expect(rows(dbPath, 'SELECT id FROM schema_migrations ORDER BY id')).toEqual([{ id: 1 }, { id: 2 }]);
    const backups = fs.readdirSync(dataDir).filter((f) => f.startsWith('app.db.bak-'));
    expect(backups).toHaveLength(1);
    expect(rows(path.join(dataDir, backups[0] as string), 'SELECT name FROM projects')).toEqual([{ name: 'keep me' }]);
    expect(rows(path.join(dataDir, backups[0] as string), 'SELECT id FROM schema_migrations')).toEqual([{ id: 1 }]);
  });

  it('rolls a failing migration back, rejects buildApp and keeps the data', async () => {
    const dataDir = tempDir();
    const s1 = await buildApp({ dataDir });
    await createProject(s1, 'precious');
    await s1.close();

    const failing: Migration = {
      id: 2,
      name: 'boom',
      up: (db) => {
        db.exec('CREATE TABLE half_done (id INTEGER)');
        throw new Error('migration exploded');
      },
    };
    const error = await buildApp({ dataDir, migrations: [...MIGRATIONS, failing] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect((error as Error).message).toContain('migration exploded');
    const dbPath = path.join(dataDir, 'app.db');
    expect(tables(dbPath)).not.toContain('half_done');
    expect(rows(dbPath, 'SELECT id FROM schema_migrations')).toEqual([{ id: 1 }]);
    expect(rows(dbPath, 'SELECT name FROM projects')).toEqual([{ name: 'precious' }]);

    // and the app still starts with the original migrations
    const again = await buildApp({ dataDir });
    await again.close();
  });
});

describe('Host header guard', () => {
  it('serves 127.0.0.1 and localhost, with or without a port', async () => {
    const s = await server();
    for (const host of ['127.0.0.1', '127.0.0.1:5174', 'localhost', 'LOCALHOST:5173']) {
      const res = await s.app.inject({ method: 'GET', url: '/api/health', headers: { host } });
      expect(res.statusCode, host).toBe(200);
    }
  });

  it('answers 421 FORBIDDEN_HOST for any other host (DNS rebinding)', async () => {
    const s = await server();
    for (const host of [
      'evil.example',
      'evil.example:5174',
      '127.0.0.1.evil.example',
      'localhost.evil.example',
      '[::1]:5174',
      '0.0.0.0',
    ]) {
      const res = await s.app.inject({ method: 'GET', url: '/api/projects', headers: { host } });
      expect(res.statusCode, host).toBe(421);
      expect(errorOf(res).code).toBe('FORBIDDEN_HOST');
    }
    const post = await s.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { host: 'evil.example' },
      payload: { name: 'x' },
    });
    expect(post.statusCode).toBe(421);
  });

  it('sends no CORS headers', async () => {
    const s = await server();
    const res = await s.app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'http://evil.example' } });
    expect(Object.keys(res.headers).some((h) => h.startsWith('access-control-'))).toBe(false);
  });
});

describe('GET /api/files', () => {
  it('rejects traversal and malformed names with 404', async () => {
    const s = await server();
    const id = uuid();
    const bad = [
      '/api/files/plans/..%2F..%2Fapp.db',
      '/api/files/plans/..%2Fapp.db',
      '/api/files/plans/../app.db',
      '/api/files/plans/%2e%2e%2fapp.db',
      '/api/files/plans/app.db',
      '/api/files/plans/.',
      `/api/files/plans/${id}.exe`,
      `/api/files/plans/${id}.png%00.pdf`,
      `/api/files/plans/${id}.png/`,
      `/api/files/models/${id}.png`,
      `/api/files/thumbs/${id}.png`,
      `/api/files/tmp/${id}.png`,
      `/api/files/..%2Ftmp/${id}.png`,
      '/api/files/thumbs/project-123.png',
    ];
    for (const url of bad) {
      const res = await s.app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(errorOf(res).code, url).toBe('NOT_FOUND');
    }
  });

  it('404s for a well-formed name that does not exist, and serves existing files with the right type', async () => {
    const s = await server();
    const id = uuid();
    expect((await s.app.inject({ method: 'GET', url: `/api/files/plans/${id}.png` })).statusCode).toBe(404);
    fs.writeFileSync(path.join(s.dataDir, 'plans', `${id}.png`), pngBytes(2, 2));
    const res = await s.app.inject({ method: 'GET', url: `/api/files/plans/${id}.png` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect((await s.app.inject({ method: 'HEAD', url: `/api/files/plans/${id}.png` })).statusCode).toBe(200);
  });
});

describe('startup GC', () => {
  async function importModel(s: TestServer, name: string): Promise<ModelImportResponse> {
    const { payload, headers } = await multipart([
      ['meta', modelMeta({ name })],
      ['file', { bytes: glbBytes(), filename: `${name}.glb` }],
      ['thumb', { bytes: pngBytes(64, 64, 50), filename: 't.png' }],
    ]);
    const res = await s.app.inject({ method: 'POST', url: '/api/models', payload, headers });
    expect(res.statusCode).toBe(201);
    return res.json() as ModelImportResponse;
  }

  it('deletes unreferenced model assets (rows, files, thumbnails) and keeps referenced ones', async () => {
    const dataDir = tempDir();
    const s1 = await server({ dataDir });
    const inLibrary = await importModel(s1, 'in-library');
    const inPlacement = await importModel(s1, 'in-placement');
    const orphan = await importModel(s1, 'orphan');
    await s1.app.inject({ method: 'DELETE', url: `/api/library/${inPlacement.libraryItem.id}` });
    await s1.app.inject({ method: 'DELETE', url: `/api/library/${orphan.libraryItem.id}` });

    const p = await createProject(s1.app);
    const layoutId = Object.keys(p.doc.layouts)[0] as string;
    const doc = withPlacements(
      p.doc,
      placement(layoutId, { kind: 'model', catalogType: null, modelAssetId: inPlacement.asset.id }),
    );
    await s1.app.inject({ method: 'PUT', url: `/api/projects/${p.project.id}/doc`, payload: { baseRev: 1, doc } });
    await s1.app.close();

    const s2 = await buildApp({ dataDir });
    cleanup.push(() => s2.close());
    const exists = (kind: 'models' | 'thumbs', file: string) => fs.existsSync(path.join(dataDir, kind, file));
    const status = async (id: string) => (await s2.inject({ method: 'GET', url: `/api/models/${id}` })).statusCode;

    expect(await status(orphan.asset.id)).toBe(404);
    expect(exists('models', `${orphan.asset.id}.glb`)).toBe(false);
    expect(exists('thumbs', `model-${orphan.asset.id}.png`)).toBe(false);

    for (const kept of [inLibrary, inPlacement]) {
      expect(await status(kept.asset.id)).toBe(200);
      expect(exists('models', `${kept.asset.id}.glb`)).toBe(true);
      expect(exists('thumbs', `model-${kept.asset.id}.png`)).toBe(true);
    }
    const bundle = (await s2.inject({ method: 'GET', url: `/api/projects/${p.project.id}` })).json() as ProjectBundle;
    expect(bundle.modelAssets.map((a) => a.id)).toEqual([inPlacement.asset.id]);
  });

  it('leaves orphan files it does not know about untouched', async () => {
    const dataDir = tempDir();
    const s1 = await buildApp({ dataDir });
    await s1.close();
    const stray = path.join(dataDir, 'plans', `${uuid()}.png`);
    fs.writeFileSync(stray, 'stray');
    const s2 = await buildApp({ dataDir });
    cleanup.push(() => s2.close());
    expect(fs.readFileSync(stray, 'utf8')).toBe('stray');
  });
});

describe('serveWebDist', () => {
  function makeDist(): string {
    const dist = tempDir();
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>spa</title>');
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    return dist;
  }

  it('serves the build, falls back to index.html for app routes and keeps /api JSON 404s', async () => {
    const s = await server({ serveWebDist: makeDist() });
    const html = await s.app.inject({ method: 'GET', url: '/' });
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain('<title>spa</title>');
    for (const url of ['/p/abc', `/p/${uuid()}?compare=1`, '/dev/3d']) {
      const res = await s.app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toContain('<title>spa</title>');
    }
    const js = await s.app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toContain('javascript');

    const missingAsset = await s.app.inject({ method: 'GET', url: '/assets/missing.js' });
    expect(missingAsset.statusCode).toBe(404);
    expect(errorOf(missingAsset).code).toBe('NOT_FOUND');
    const missingApi = await s.app.inject({ method: 'GET', url: '/api/nope' });
    expect(missingApi.statusCode).toBe(404);
    expect(errorOf(missingApi).code).toBe('NOT_FOUND');
    expect((await s.app.inject({ method: 'POST', url: '/p/abc' })).statusCode).toBe(404);
  });

  it('applies the Host guard to static files too', async () => {
    const s = await server({ serveWebDist: makeDist() });
    const res = await s.app.inject({ method: 'GET', url: '/', headers: { host: 'evil.example' } });
    expect(res.statusCode).toBe(421);
  });

  it('does not serve the web app when not asked to', async () => {
    const s = await server();
    expect((await s.app.inject({ method: 'GET', url: '/' })).statusCode).toBe(404);
  });
});
