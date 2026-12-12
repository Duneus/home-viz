import path from 'node:path';

export interface ServerConfig {
  dataDir: string;
  port: number;
  serveWeb: boolean;
  logLevel: string;
}

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

/** WP-02 extends this with limits; the env variables are those of A§10.2. */
export function resolveConfig(env: NodeJS.ProcessEnv): ServerConfig {
  return {
    dataDir: env.HVM_DATA_DIR ? path.resolve(env.HVM_DATA_DIR) : path.join(REPO_ROOT, 'data'),
    port: Number(env.HVM_PORT ?? 5174),
    serveWeb: env.HVM_SERVE_WEB === '1',
    logLevel: env.HVM_LOG_LEVEL ?? 'info',
  };
}
