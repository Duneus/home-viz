import type { AppSettings } from '@hvm/domain';
import { AppSettingsSchema, routePatterns } from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { getSettings, putSettings } from '../repos/settings';

export function registerSettingsRoutes(app: FastifyInstance, { db }: AppContext): void {
  app.get(routePatterns.settings, async (): Promise<AppSettings> => getSettings(db));

  app.put(routePatterns.settings, async (req): Promise<AppSettings> => {
    const settings = AppSettingsSchema.parse(req.body);
    putSettings(db, settings);
    return settings;
  });
}
