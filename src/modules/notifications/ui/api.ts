/**
 * Small typed fetch helper for the notification screens. Parses the shared API envelope; never throws.
 * A shared helper is proposed in docs/proposals/member-5/CONTRACT_PROPOSAL.md.
 */
import { z } from 'zod';

export interface ApiFailure {
  code: string;
  message: string;
}
export type ApiResult<T> =
  { ok: true; data: T; nextCursor: string | null } | { ok: false; error: ApiFailure };

const Envelope = z.union([
  z.object({
    ok: z.literal(true),
    data: z.unknown(),
    meta: z.object({ nextCursor: z.string().nullable().optional() }).optional(),
  }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }) }),
]);

const unavailable = (): { ok: false; error: ApiFailure } => ({
  ok: false,
  error: { code: 'SERVICE_UNAVAILABLE', message: 'service.unavailable' },
});

export async function callApi<S extends z.ZodTypeAny>(
  path: string,
  schema: S,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult<z.output<S>>> {
  try {
    const response = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? {} : { 'Content-Type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const envelope = Envelope.safeParse(await response.json());
    if (!envelope.success) return unavailable();
    if (!envelope.data.ok) return { ok: false, error: envelope.data.error };
    const data = schema.safeParse(envelope.data.data);
    if (!data.success) return unavailable();
    return {
      ok: true,
      data: data.data as z.output<S>,
      nextCursor: envelope.data.meta?.nextCursor ?? null,
    };
  } catch {
    return unavailable();
  }
}
