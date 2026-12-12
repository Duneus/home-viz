import { type AppSettings, DEFAULT_APP_SETTINGS } from '@hvm/domain';
import { AppSettingsSchema } from '@hvm/shared';
import type { Db } from '../db/connection';

/** Defaults when unset; a stored value that no longer validates also falls back to the defaults. */
export function getSettings(db: Db): AppSettings {
  const row = db.prepare('SELECT data FROM app_settings WHERE id = 1').get() as { data: string } | undefined;
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  const parsed = AppSettingsSchema.safeParse(JSON.parse(row.data));
  return parsed.success ? parsed.data : { ...DEFAULT_APP_SETTINGS };
}

export function putSettings(db: Db, settings: AppSettings): void {
  db.prepare(
    'INSERT INTO app_settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
  ).run(JSON.stringify(settings));
}
