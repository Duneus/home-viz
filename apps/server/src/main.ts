import './nodeGuard';
import { resolveConfig } from './config';

const config = resolveConfig(process.env);

// Dynamic import so no static import can evaluate better-sqlite3 before the Node guard ran (A§1.4).
let app: typeof import('./app');
try {
  app = await import('./app.js');
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  console.error(`better-sqlite3 failed to load (${message}). Run "nvm use 24" and "pnpm install" in the repo root.`);
  process.exit(1);
}

let server: Awaited<ReturnType<typeof app.buildApp>>;
try {
  server = await app.buildApp({
    dataDir: config.dataDir,
    serveWebDist: config.serveWeb ? config.webDist : null,
    limits: config.limits,
    logger: { level: config.logLevel },
  });
} catch (e) {
  // A DatabaseError message already reads "Database error at <absolute path>: <reason>" (A§8.4).
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}
await server.listen({ host: '127.0.0.1', port: config.port });
