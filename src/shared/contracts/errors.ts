import { z } from 'zod';

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'ACCOUNT_PENDING',
  'ACCOUNT_REJECTED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_DISABLED',
  'FORBIDDEN',
  'OWNER_PROTECTED',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
  'ARCHIVE_READ_ONLY',
  'PRECONDITION_FAILED',
  'REAUTH_REQUIRED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'UPLOAD_NOT_VERIFIED',
  'DRIVE_NOT_CONNECTED',
  'OWNER_DRIVE_UNAVAILABLE',
  'ATTACHMENT_NOT_ALLOWED',
  'NOTEPAD_VERSION_CONFLICT',
  'NOTEPAD_TOO_LARGE',
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface AppError {
  code: ErrorCode;
  /** Safe, localizable key preferred. Never echoes SQL, stack traces, Drive IDs, tokens or other users' data. */
  message: string;
  /** Field path + issue code only; never the offending value. */
  details?: { path: string; issue: string }[];
  retryAfterSeconds?: number;
}

export type Result<T, E = AppError> = { ok: true; value: T } | { ok: false; error: E };

export type ApiSuccess<T> = { ok: true; data: T; meta?: { nextCursor?: string | null } };
export type ApiFailure = { ok: false; error: AppError & { requestId: string } };
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/** HTTP mapping from API_CONTRACTS.md §1. Total over ErrorCode (compile-time checked). */
export const HTTP_STATUS_BY_ERROR_CODE: Readonly<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  ACCOUNT_PENDING: 403,
  ACCOUNT_REJECTED: 403,
  ACCOUNT_SUSPENDED: 403,
  ACCOUNT_DISABLED: 403,
  FORBIDDEN: 403,
  ATTACHMENT_NOT_ALLOWED: 403,
  OWNER_PROTECTED: 403,
  REAUTH_REQUIRED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  DRIVE_NOT_CONNECTED: 409,
  NOTEPAD_VERSION_CONFLICT: 409,
  ARCHIVE_READ_ONLY: 409,
  PRECONDITION_FAILED: 412,
  PAYLOAD_TOO_LARGE: 413,
  NOTEPAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  VALIDATION_FAILED: 422,
  IDEMPOTENCY_KEY_REUSED: 422,
  UPLOAD_NOT_VERIFIED: 422,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  SERVICE_UNAVAILABLE: 503,
  OWNER_DRIVE_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E = AppError>(error: E): Result<never, E> => ({ ok: false, error });
export const appError = (
  code: ErrorCode,
  message: string,
  extra?: Pick<AppError, 'details' | 'retryAfterSeconds'>,
): AppError => ({ code, message, ...extra });

export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().optional(),
});
export type PageQuery = z.infer<typeof PageQuery>;
