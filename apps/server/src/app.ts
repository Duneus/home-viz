import fs from 'node:fs';
import path from 'node:path';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppContext } from './context';
import { type Db, openDatabase } from './db/connection';
import { type Migration, migrate } from './db/migrate';
import { AppError, registerErrorHandling } from './errors';
import { runStartupGc } from './gc';
import { DEFAULT_LIMITS, type Limits } from './limits';
import { registerDetectionRoutes } from './routes/detection';
import { registerFileRoutes } from './routes/files';
import { registerHealthRoutes } from './routes/health';
import { registerLibraryRoutes } from './routes/library';
import { registerModelRoutes } from './routes/models';
import { registerPlanRoutes } from './routes/plan';
import { registerProjectRoutes } from './routes/projects';
import { registerSettingsRoutes } from './routes/settings';
import { DataDir } from './storage/files';

export { DatabaseError } from './db/connection';
export { DEFAULT_LIMITS, type Limits };

export interface AppOptions {
  dataDir: string;
  serveWebDist?: string | null; // apps/web/dist in `pnpm start` / e2e
  limits?: Partial<Limits>; // tests shrink them
  logger?: boolean | { level: string };
  /** Replaces the built-in migration list (tests). */
  migrations?: readonly Migration[];
}

const ALLOWED_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);
const META_FIELD_BYTES = 1024 * 1024;

/** DNS-rebinding guard (A§8.8): only requests addressed to 127.0.0.1 or localhost are served. */
function hostnameOf(hostHeader: string | undefined): string {
  return (hostHeader ?? '').toLowerCase().replace(/:\d*$/, '');
}

/**
 * Builds the complete server (A§8) without listening. Rejects with a DatabaseError when the database is corrupt or a
 * migration fails; the database file is never deleted or recreated.
 */
export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const limits: Limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const webDist = opts.serveWebDist ? path.resolve(opts.serveWebDist) : null;
  if (webDist && !fs.existsSync(path.join(webDist, 'index.html'))) {
    throw new Error(`The web app is not built: ${path.join(webDist, 'index.html')} is missing. Run "pnpm build".`);
  }

  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: limits.jsonBodyBytes });
  const data = new DataDir(path.resolve(opts.dataDir));
  data.prepare();

  let db: Db;
  try {
    db = openDatabase(data.dbPath);
    await migrate(db, data.dbPath, opts.migrations, (m) => app.log.info(m));
  } catch (e) {
    await app.close();
    throw e;
  }
  app.addHook('onClose', async () => {
    db.close();
  });
  runStartupGc(db, data, (m) => app.log.info(m));

  const ctx: AppContext = { db, data, limits };

  app.addHook('onRequest', async (req) => {
    if (!ALLOWED_HOSTNAMES.has(hostnameOf(req.headers.host))) {
      throw new AppError('FORBIDDEN_HOST', 'Requests must be addressed to 127.0.0.1 or localhost.');
    }
  });
  registerErrorHandling(app, { spaFallback: webDist !== null });

  await app.register(fastifyMultipart, {
    limits: {
      // Per-file limits are enforced (with a 413) by receiveFile; this one only has to be above all of them.
      fileSize: Math.max(limits.planOriginalBytes, limits.planRasterBytes, limits.thumbBytes, limits.modelBytes) + 1,
      fieldSize: META_FIELD_BYTES,
      files: 4,
      fields: 4,
      parts: 8,
    },
  });

  registerHealthRoutes(app, ctx);
  registerProjectRoutes(app, ctx);
  registerPlanRoutes(app, ctx);
  registerDetectionRoutes(app, ctx);
  registerLibraryRoutes(app, ctx);
  registerModelRoutes(app, ctx);
  registerSettingsRoutes(app, ctx);
  registerFileRoutes(app, ctx);

  if (webDist) await app.register(fastifyStatic, { root: webDist });
  return app;
}
