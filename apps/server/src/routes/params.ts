import { invalid } from '../errors';
import { UUID_PATTERN } from '../storage/files';

/** `:id` route parameters are UUIDs (A§8.7). */
export function idParam(params: unknown, name = 'id'): string {
  const value = (params as Record<string, unknown> | undefined)?.[name];
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) throw invalid(`"${name}" must be a UUID.`);
  return value;
}
