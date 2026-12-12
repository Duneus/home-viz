import { DomainError } from './errors';
import type { ProjectDoc } from './types';
import { DOC_SCHEMA_VERSION } from './types';

/**
 * Brings a stored document up to the current schema version. v1 is the identity; every later version adds one
 * step function. Throws DomainError('DOC_TOO_NEW') for versions above the current one.
 */
export function migrateDoc(raw: unknown): ProjectDoc {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new DomainError('INVALID_ARGUMENT', 'document must be an object');
  }
  const version = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new DomainError('INVALID_ARGUMENT', `invalid schemaVersion: ${String(version)}`);
  }
  if (version > DOC_SCHEMA_VERSION) {
    throw new DomainError('DOC_TOO_NEW', `document schema v${version} is newer than supported v${DOC_SCHEMA_VERSION}`);
  }
  return raw as ProjectDoc;
}
