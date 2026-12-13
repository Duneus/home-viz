import type { ApiErrorBody, ApiErrorCode } from '@hvm/shared';

/** Default budget for ordinary JSON calls; uploads pass a larger one. */
export const DEFAULT_TIMEOUT_MS = 15_000;
export const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * - `http`: the server answered with an error status (`status`, `code`, `details` come from its error body).
 * - `network`: no answer (server down, connection refused, aborted by the browser).
 * - `timeout`: no answer within `timeoutMs`.
 * - `aborted`: the caller's own `signal` fired.
 */
export type ApiErrorKind = 'http' | 'network' | 'timeout' | 'aborted';

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly code: ApiErrorCode | null = null,
    readonly details?: unknown,
  ) {
    super(message);
  }

  /** The server could not be reached at all (as opposed to answering with an error). */
  get isUnreachable(): boolean {
    return this.kind === 'network' || this.kind === 'timeout';
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** True for "server down / unreachable" failures: the full-page "Can't reach the local server" state (§5.5). */
export function isServerUnreachable(e: unknown): boolean {
  return e instanceof ApiError && e.isUnreachable;
}

export interface RequestOptions {
  /** Plain objects are sent as JSON; `FormData` as multipart. */
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Let the request outlive the page (a flush on page hide). Browsers cap such bodies at 64 KB: small PUTs only. */
  keepalive?: boolean;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const err = (value as { error: unknown }).error;
  return typeof err === 'object' && err !== null && typeof (err as { message?: unknown }).message === 'string';
}

async function toHttpError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON error page (a proxy, a crashed server): fall through to the generic text.
  }
  if (isErrorBody(body)) {
    const { code, message, details } = body.error;
    return new ApiError('http', message, res.status, code, details);
  }
  return new ApiError('http', `The server answered ${res.status} ${res.statusText}`.trim(), res.status);
}

/** `fetch` with a timeout, JSON in/out and typed errors. 204 resolves to `undefined`. */
export async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
  const { body, timeoutMs = DEFAULT_TIMEOUT_MS, signal, keepalive } = opts;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  const init: RequestInit = { method, signal: controller.signal, headers: { Accept: 'application/json' } };
  if (keepalive) init.keepalive = true;
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
  }

  try {
    let res: Response;
    try {
      res = await fetch(path, init);
    } catch (e) {
      if (timedOut) throw new ApiError('timeout', 'The server took too long to answer.');
      if (signal?.aborted) throw new ApiError('aborted', 'The request was cancelled.');
      throw new ApiError('network', e instanceof Error ? e.message : 'Network error');
    }
    if (!res.ok) throw await toHttpError(res);
    if (res.status === 204) return undefined as T;
    try {
      return (await res.json()) as T;
    } catch {
      if (timedOut) throw new ApiError('timeout', 'The server took too long to answer.');
      throw new ApiError('http', 'The server sent an unreadable response.', res.status);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
  delete: <T = void>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};

/** A short, user-facing sentence for an unexpected error (toasts, inline dialog errors). */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.isUnreachable) return "Can't reach the local server.";
    return e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong.';
}
