import type { Db } from './db/connection';
import type { Limits } from './limits';
import type { DataDir } from './storage/files';

/** What every route module needs; built once by buildApp. */
export interface AppContext {
  db: Db;
  data: DataDir;
  limits: Limits;
}
