import type { ApiErrorCode } from './dto';

/** HTTP status per error code (A§8.8). */
export const API_ERROR_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  FILE_INVALID: 422,
  FORBIDDEN_HOST: 421,
  INTERNAL: 500,
};
