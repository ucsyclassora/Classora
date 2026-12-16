import { z } from 'zod';
import { appError, err, ok, PageQuery } from '@/shared/contracts';
import { getAuthorizationService } from '@/platform/authz/server';
import { parseQuery, withApi } from '@/platform/http';
import { createServerSupabaseClient } from '@/platform/supabase/server';

export const dynamic = 'force-dynamic';

const AuditQuery = PageQuery.extend({
  action: z
    .string()
    .regex(/^[a-z_.]{1,100}$/)
    .optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.string().max(100).optional(),
  targetId: z.string().max(200).optional(),
});

const decodeCursor = (cursor: string | undefined): number | null => {
  if (cursor === undefined) return null;
  try {
    const id = Number(
      (JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { id?: unknown }).id,
    );
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
};
const encodeCursor = (id: number): string =>
  Buffer.from(JSON.stringify({ id }), 'utf8').toString('base64url');

interface Row {
  id: number;
  occurred_at: string;
  actor_type: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  academic_year_id: string | null;
  outcome: string;
  reason: string | null;
  metadata: unknown;
  request_id: string | null;
}

/** X-3 — audit log (permission `audit.view`; user-scoped client so RLS applies as well). Keyset pagination. */
export const GET = withApi(async ({ request }) => {
  const authz = await getAuthorizationService();
  const ctx = await authz.getContext(request);
  if (!ctx.ok) return ctx;
  const allowed = authz.requirePermission(ctx.value, 'audit.view');
  if (!allowed.ok) return allowed;

  const query = parseQuery(request.url, AuditQuery);
  if (!query.ok) return query;
  const { limit, cursor, action, actorId, targetType, targetId } = query.value;
  const before = decodeCursor(cursor);
  if (cursor !== undefined && before === null) {
    return err(
      appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: 'cursor', issue: 'invalid_cursor' }],
      }),
    );
  }

  const supabase = await createServerSupabaseClient();
  let q = supabase
    .from('audit_events')
    .select(
      'id,occurred_at,actor_type,actor_id,actor_role,action,target_type,target_id,academic_year_id,outcome,reason,metadata,request_id',
    )
    .order('id', { ascending: false })
    .limit(limit + 1);
  if (before !== null) q = q.lt('id', before);
  if (action !== undefined) q = q.eq('action', action);
  if (actorId !== undefined) q = q.eq('actor_id', actorId);
  if (targetType !== undefined) q = q.eq('target_type', targetType);
  if (targetId !== undefined) q = q.eq('target_id', targetId);

  const { data, error } = await q;
  if (error !== null) return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
  const rows = (data ?? []) as Row[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const items = page.map((r) => ({
    id: r.id,
    occurredAt: r.occurred_at,
    actorType: r.actor_type,
    actorId: r.actor_id,
    actorRole: r.actor_role,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    academicYearId: r.academic_year_id,
    outcome: r.outcome,
    reason: r.reason,
    metadata: r.metadata,
    requestId: r.request_id,
  }));
  return ok({
    data: { items },
    meta: { nextCursor: rows.length > limit && last !== undefined ? encodeCursor(last.id) : null },
  });
});
