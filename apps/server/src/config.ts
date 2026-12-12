import path from 'node:path';
import { DEFAULT_LIMITS, type Limits } from './limits';

export interface ServerConfig {
  dataDir: string;
  port: number;
  serveWeb: boolean;
  /** apps/web/dist; only used when `serveWeb` is set. */
  webDist: string;
  limits: Limits;
  logLevel: string;
}

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

/** The environment variables are those of A§10.2. */
export function resolveConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const port = Number(env.HVM_PORT ?? 5174);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`HVM_PORT must be a port number (got "${env.HVM_PORT}")`);
  }
  return {
    dataDir: env.HVM_DATA_DIR ? path.resolve(env.HVM_DATA_DIR) : path.join(REPO_ROOT, 'data'),
    port,
    serveWeb: env.HVM_SERVE_WEB === '1',
    webDist: path.join(REPO_ROOT, 'apps/web/dist'),
    limits: DEFAULT_LIMITS,
    logLevel: env.HVM_LOG_LEVEL ?? 'info',
  };
}
