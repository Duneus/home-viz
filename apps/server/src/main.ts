import './nodeGuard';
import { resolveConfig } from './config';

const config = resolveConfig(process.env);

// Dynamic import so no static import can evaluate better-sqlite3 before the Node guard ran (A§1.4).
let buildApp: typeof import('./app')['buildApp'];
try {
  ({ buildApp } = await import('./app.js'));
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  console.error(`better-sqlite3 failed to load (${message}). Run "nvm use 24" and "pnpm install" in the repo root.`);
  process.exit(1);
}

const app = await buildApp({ dataDir: config.dataDir, logger: { level: config.logLevel } });
await app.listen({ host: '127.0.0.1', port: config.port });
