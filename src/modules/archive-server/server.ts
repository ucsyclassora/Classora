import 'server-only';
import { AcademicYearId, err, ok } from '@/shared/contracts';
import { getAuditService } from '@/platform/audit/server';
import { decodeJwtPayload, lastAuthenticatedAt, notFound } from '@/platform/authz';
import { getAuthorizationService } from '@/platform/authz/server';
import { getEventBus } from '@/platform/events/server';
import { withApi } from '@/platform/http';
import { parseIdempotencyKey, runIdempotent } from '@/platform/idempotency';
import { createSupabaseIdempotencyStore } from '@/platform/idempotency/server';
import type { JobHandler } from '@/platform/jobs';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import { createDisabledDriveGateway } from '@/modules/drive';
import {
  archiveAcademicYear,
  createArchiveJobHandlers,
  createArchiveRoutes,
  createArchiveService,
  createDeletionExecutor,
  storageUnavailable,
  unavailableExporter,
  unavailableRestorer,
  type ArchiveRoutes,
  type ArchiveService,
  type RouteHandler,
} from '@/modules/archive';
import { createArchiveServerOps } from './adapters/ops-archive';

/** Per-request composition root of the archive module. */
async function build(): Promise<ArchiveService> {
  const ops = createArchiveServerOps();
  return createArchiveService({
    repo: ops.repository,
    classroom: await getClassroomPort(),
    authz: await getAuthorizationService(),
    audit: getAuditService(),
    source: ops.source,
    enqueue: ops.enqueueJob,
    // MERGE(Part A): replace the next five with real storage. Until then every one of them fails closed.
    drive: createDisabledDriveGateway(),
    backupParentDriveId: '',
    exporter: unavailableExporter,
    restorer: unavailableRestorer,
    backupReadiness: () => err(storageUnavailable()),
    deleter: createDeletionExecutor(ops.repository, ops.source),
  });
}

async function sessionAuthTime(): Promise<Date | null> {
  const supabase = await createServerSupabaseClient();
  // `getUser()` verifies the session with the Auth server before the token is decoded for `amr`.
  const verified = await supabase.auth.getUser();
  if (verified.error !== null) return null;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token === undefined ? null : lastAuthenticatedAt(decodeJwtPayload(token)?.amr);
}

export async function getArchiveRoutes(): Promise<ArchiveRoutes> {
  const service = await build();
  const authz = await getAuthorizationService();
  return createArchiveRoutes({
    authenticate: (request) => authz.getContext(request),
    service,
    idempotency: {
      parseKey: parseIdempotencyKey,
      run: runIdempotent,
      store: createSupabaseIdempotencyStore(),
    },
    lastAuthenticatedAt: () => sessionAuthTime(),
  });
}

/** Lazy route handler, so route files stay one line each. */
export const archiveRoute =
  (name: keyof ArchiveRoutes): RouteHandler =>
  async (request, context) =>
    (await getArchiveRoutes())[name](request, context);

/** C-4 `POST /api/v1/academic-years/{yearId}/archive`. */
export const archiveYearRoute: RouteHandler = (request, context) =>
  withApi(async ({ request: req }) => {
    const authz = await getAuthorizationService();
    const ctx = await authz.getContext(req);
    if (!ctx.ok) return ctx;
    const raw = (await context.params).yearId;
    const yearId = AcademicYearId.safeParse(raw);
    if (!yearId.success) return err(notFound());
    const r = await archiveAcademicYear(
      { authz, archiveYear: createArchiveServerOps().archiveYear, events: getEventBus() },
      ctx.value,
      yearId.data,
      { lastAuthenticatedAt: await sessionAuthTime() },
    );
    return r.ok ? ok({ data: r.value }) : r;
  })(request);

/** Job handlers for `composition/job-handlers.ts`. None of them can delete anything (INV-11). */
export function getArchiveJobHandlers(): Promise<Record<string, JobHandler>> {
  return Promise.resolve(createArchiveJobHandlers(build));
}
