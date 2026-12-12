import { type HealthResponse, routePatterns } from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import pkg from '../../package.json' with { type: 'json' };
import type { AppContext } from '../context';

export function registerHealthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get(
    routePatterns.health,
    async (): Promise<HealthResponse> => ({
      ok: true,
      version: pkg.version,
      dataDir: ctx.data.root,
    }),
  );
}
