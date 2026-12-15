import {
  HTTP_STATUS_BY_ERROR_CODE,
  type ApiFailure,
  type ApiSuccess,
  type AppError,
} from '@/shared/contracts';

/** All /api responses are private, non-cacheable and non-sniffable (API_CONTRACTS.md §1 "Caching"). */
export function baseHeaders(requestId: string): Headers {
  const h = new Headers();
  h.set('Cache-Control', 'private, no-store');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Request-Id', requestId);
  h.set('Content-Type', 'application/json; charset=utf-8');
  return h;
}

export interface OkOptions {
  status?: number;
  requestId: string;
  meta?: { nextCursor?: string | null };
}

export function jsonOk<T>(data: T, options: OkOptions): Response {
  const body: ApiSuccess<T> =
    options.meta === undefined ? { ok: true, data } : { ok: true, data, meta: options.meta };
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: baseHeaders(options.requestId),
  });
}

export function noContent(requestId: string): Response {
  const h = baseHeaders(requestId);
  h.delete('Content-Type');
  return new Response(null, { status: 204, headers: h });
}

export function jsonError(error: AppError, requestId: string): Response {
  const body: ApiFailure = { ok: false, error: { ...error, requestId } };
  const headers = baseHeaders(requestId);
  if (error.code === 'RATE_LIMITED' && error.retryAfterSeconds !== undefined) {
    headers.set('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterSeconds))));
  }
  return new Response(JSON.stringify(body), {
    status: HTTP_STATUS_BY_ERROR_CODE[error.code],
    headers,
  });
}
