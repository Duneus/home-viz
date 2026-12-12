import type { Migration } from '../migrate';
import { init001 } from './001_init';

/** In order. Add new migrations at the end; never edit an applied one. */
export const MIGRATIONS: readonly Migration[] = [init001];
