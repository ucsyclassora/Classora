import type { z } from 'zod';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';

/** Field path + issue code only. The offending VALUE is never echoed (it may be a secret or another user's data). */
export function zodIssuesToDetails(
  issues: readonly z.ZodIssue[],
): { path: string; issue: string }[] {
  return issues.slice(0, 20).map((i) => ({ path: i.path.join('.') || '(root)', issue: i.code }));
}

export function validationFailed(issues: readonly z.ZodIssue[]): AppError {
  return appError('VALIDATION_FAILED', 'validation.failed', {
    details: zodIssuesToDetails(issues),
  });
}

export const DEFAULT_MAX_BODY_BYTES = 64 * 1024;

/** Read at most `maxBytes` of the request body; abort as soon as the cap is exceeded. */
export async function readTextLimited(
  request: Request,
  maxBytes: number,
): Promise<Result<string, AppError>> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > maxBytes) {
    return err(appError('PAYLOAD_TOO_LARGE', 'request.too_large'));
  }
  if (request.body === null) return ok('');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return err(appError('PAYLOAD_TOO_LARGE', 'request.too_large'));
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return ok(new TextDecoder().decode(merged));
}

/** Parse + validate a JSON body. Write schemas are `.strict()`: unknown keys => 422, never silently ignored. */
export async function parseJsonBody<S extends z.ZodTypeAny>(
  request: Request,
  schema: S,
  options: { maxBytes?: number } = {},
): Promise<Result<z.infer<S>, AppError>> {
  const type = request.headers.get('content-type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(type)) {
    return err(appError('UNSUPPORTED_MEDIA_TYPE', 'request.unsupported_media_type'));
  }
  const text = await readTextLimited(request, options.maxBytes ?? DEFAULT_MAX_BODY_BYTES);
  if (!text.ok) return text;
  let json: unknown;
  try {
    json = JSON.parse(text.value);
  } catch {
    return err(
      appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: '(root)', issue: 'invalid_json' }],
      }),
    );
  }
  const parsed = schema.safeParse(json);
  return parsed.success
    ? ok(parsed.data as z.infer<S>)
    : err(validationFailed(parsed.error.issues));
}

/** Query strings are validated too. */
export function parseQuery<S extends z.ZodTypeAny>(
  url: string | URL,
  schema: S,
): Result<z.infer<S>, AppError> {
  const u = typeof url === 'string' ? new URL(url) : url;
  const parsed = schema.safeParse(Object.fromEntries(u.searchParams.entries()));
  return parsed.success
    ? ok(parsed.data as z.infer<S>)
    : err(validationFailed(parsed.error.issues));
}
