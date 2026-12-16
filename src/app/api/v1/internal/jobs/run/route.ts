import { appError, err, ok } from '@/shared/contracts';
import { getServerEnv } from '@/platform/config/server';
import { withApi } from '@/platform/http';
import { createJobRegistry, processDueJobs, verifyCronAuthorization } from '@/platform/jobs';
import { createSupabaseJobStore } from '@/platform/jobs/server';
import { registerJobHandlers } from '@/composition/job-handlers';

export const dynamic = 'force-dynamic';

// Composition root for job handlers: `src/composition/job-handlers.ts` (platform/* may not import modules).
// NEVER register permanent-deletion work there (INV-11).
const registry = registerJobHandlers(createJobRegistry());

/**
 * X-2 — processes due background_jobs. Bearer ${CRON_SECRET} (constant-time). Idempotent.
 * POST: GitHub Actions / any scheduler. GET: Vercel Cron (it sends `Authorization: Bearer $CRON_SECRET` on GET).
 */
const handle = withApi(async ({ request, logger }) => {
  const secret = getServerEnv().CRON_SECRET;
  if (secret === undefined) return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
  if (!verifyCronAuthorization(request.headers.get('authorization'), secret)) {
    return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));
  }
  const summary = await processDueJobs({ store: createSupabaseJobStore(), registry, logger });
  return ok({ data: summary });
});

export const POST = handle;
export const GET = handle;
