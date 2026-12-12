export const DOMAIN_ERROR_CODES = [
  'DEGENERATE_WALL',
  'NO_ROOM',
  'OUT_OF_WORLD',
  'LAST_LAYOUT',
  'NOT_FOUND',
  'INVALID_ARGUMENT',
  'DOC_TOO_NEW',
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

/** Thrown by domain ops for invalid requests (A§4). UI validation prevents it on the happy path. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'DomainError';
    this.code = code;
  }
}

/** Body of every WP-00 stub. `name` is the function, `wp` the work package that implements it. */
export function notImplemented(name: string, wp: string): never {
  throw new Error(`not implemented: ${name} (${wp})`);
}
