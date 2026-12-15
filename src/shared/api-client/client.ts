import { z } from 'zod';
import type { MessageKey } from '../i18n';
import { errorKeyFor } from './errors';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiError {
  /** 0 when the request never reached the server. */
  status: number;
  /** A contract `ErrorCode`, or `NETWORK` / `BAD_RESPONSE` produced by this client. */
  code: string;
  /** Localizable key. Raw server text is never shown. */
  messageKey: MessageKey;
  requestId: string | null;
  retryAfterSeconds: number | null;
}

export type ApiResult<T> =
  { ok: true; data: T; nextCursor: string | null } | { ok: false; error: ApiError };

const Success = z.object({
  ok: z.literal(true),
  data: z.unknown(),
  meta: z.object({ nextCursor: z.string().nullable().optional() }).passthrough().optional(),
});
const Failure = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string().optional(),
    requestId: z.string().optional(),
    retryAfterSeconds: z.number().optional(),
  }),
});

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Required by the spec on creating POSTs: reuse the same key when retrying the same content. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

function failure(
  status: number,
  code: string,
  requestId: string | null = null,
  retryAfterSeconds: number | null = null,
): { ok: false; error: ApiError } {
  return {
    ok: false,
    error: { status, code, messageKey: errorKeyFor(code), requestId, retryAfterSeconds },
  };
}

/**
 * The one place new UI talks to the backend. Same-origin, cookie session, standard envelope.
 * Every response is validated with a contract schema; nothing here ever throws or logs a body.
 */
export async function apiRequest<S extends z.ZodTypeAny>(
  fetchFn: FetchFn,
  path: string,
  schema: S,
  options: RequestOptions = {},
): Promise<ApiResult<z.output<S>>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey !== undefined) headers['Idempotency-Key'] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetchFn(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch {
    return failure(0, 'NETWORK');
  }

  const headerRequestId = response.headers.get('x-request-id');
  const retryHeader = Number(response.headers.get('retry-after'));
  const retryAfter = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : null;

  let body: unknown;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
  }

  const failed = Failure.safeParse(body);
  if (failed.success) {
    const e = failed.data.error;
    return failure(
      response.status,
      e.code,
      e.requestId ?? headerRequestId,
      e.retryAfterSeconds ?? retryAfter,
    );
  }
  if (!response.ok) {
    const code =
      response.status === 401
        ? 'UNAUTHENTICATED'
        : response.status === 429
          ? 'RATE_LIMITED'
          : 'INTERNAL';
    return failure(response.status, code, headerRequestId, retryAfter);
  }

  const envelope = response.status === 204 ? null : Success.safeParse(body);
  if (envelope !== null && !envelope.success)
    return failure(response.status, 'BAD_RESPONSE', headerRequestId);
  const data = schema.safeParse(envelope === null ? undefined : envelope.data.data);
  if (!data.success) return failure(response.status, 'BAD_RESPONSE', headerRequestId);
  return {
    ok: true,
    data: data.data as z.output<S>,
    nextCursor: envelope?.data.meta?.nextCursor ?? null,
  };
}
