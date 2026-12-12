import { type HealthResponse, routes } from '@hvm/shared';
import Fastify, { type FastifyInstance } from 'fastify';

const MiB = 1024 * 1024;

export interface Limits {
  planOriginalBytes: number;
  planRasterBytes: number;
  thumbBytes: number;
  modelBytes: number;
  jsonBodyBytes: number;
}
export const DEFAULT_LIMITS: Limits = {
  planOriginalBytes: 100 * MiB,
  planRasterBytes: 250 * MiB,
  thumbBytes: 2 * MiB,
  modelBytes: 50 * MiB,
  jsonBodyBytes: 25 * MiB,
};

export interface AppOptions {
  dataDir: string;
  serveWebDist?: string | null; // apps/web/dist in `pnpm start` / e2e
  limits?: Partial<Limits>; // tests shrink them
  logger?: boolean | { level: string };
}

/** Scaffold: only /api/health. WP-02 builds the complete API (A§8.7) on this function. */
export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });
  app.get(routes.health, async (): Promise<HealthResponse> => ({ ok: true, version: '0.0.0', dataDir: opts.dataDir }));
  return app;
}
