import type {} from '@fastify/static';
import { API_ERROR_STATUS, type ApiErrorBody, type ApiErrorCode } from '@hvm/shared';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  readonly status: number;
  constructor(
    public code: ApiErrorCode,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = API_ERROR_STATUS[code];
  }
}

export const notFound = (what: string): AppError => new AppError('NOT_FOUND', `${what} not found`);
export const invalid = (message: string, details?: unknown): AppError =>
  new AppError('VALIDATION_FAILED', message, details);

export function zodDetails(error: ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

function body(code: ApiErrorCode, message: string, details?: unknown): ApiErrorBody {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

/** Fastify/plugin error codes (A§8.8) that carry their own meaning. */
function fromFastifyError(error: FastifyError): { code: ApiErrorCode; message: string } | null {
  switch (error.code) {
    case 'FST_REQ_FILE_TOO_LARGE':
    case 'FST_ERR_CTP_BODY_TOO_LARGE':
    case 'FST_FILES_LIMIT':
    case 'FST_PARTS_LIMIT':
    case 'FST_FIELDS_LIMIT':
      return { code: 'PAYLOAD_TOO_LARGE', message: 'The upload is too large.' };
    case 'FST_ERR_CTP_INVALID_MEDIA_TYPE':
      return { code: 'UNSUPPORTED_MEDIA_TYPE', message: error.message };
    default:
      break;
  }
  const status = error.statusCode ?? 500;
  if (status === 413) return { code: 'PAYLOAD_TOO_LARGE', message: error.message };
  if (status === 415) return { code: 'UNSUPPORTED_MEDIA_TYPE', message: error.message };
  if (status === 404) return { code: 'NOT_FOUND', message: error.message };
  if (status >= 400 && status < 500) return { code: 'VALIDATION_FAILED', message: error.message };
  return null;
}

export function registerErrorHandling(app: FastifyInstance, opts: { spaFallback: boolean }): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send(body(error.code, error.message, error.details));
    }
    if (error instanceof ZodError) {
      return reply
        .status(API_ERROR_STATUS.VALIDATION_FAILED)
        .send(body('VALIDATION_FAILED', 'The request is invalid.', zodDetails(error)));
    }
    const mapped = typeof error === 'object' && error !== null ? fromFastifyError(error as FastifyError) : null;
    if (mapped) return reply.status(API_ERROR_STATUS[mapped.code]).send(body(mapped.code, mapped.message));
    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send(body('INTERNAL', 'Internal server error.'));
  });

  app.setNotFoundHandler(async (request, reply) => {
    const pathname = request.url.split('?')[0] ?? '';
    const isPage = !pathname.startsWith('/api/') && !(pathname.split('/').pop() ?? '').includes('.');
    if (opts.spaFallback && isPage && (request.method === 'GET' || request.method === 'HEAD')) {
      return reply.type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply.status(404).send(body('NOT_FOUND', `${request.method} ${pathname} not found`));
  });
}
