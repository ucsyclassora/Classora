import { z } from 'zod';
import {
  ArchiveRunId,
  PageQuery,
  err,
  ok,
  type AppError,
  type AuthContext,
  type Result,
} from '@/shared/contracts';
import { parseJsonBody, parseQuery, withApi } from '@/platform/http';
import { notFound } from '@/platform/authz';
import type { IdempotencyStore, runIdempotent } from '@/platform/idempotency';
import type { ArchiveService } from '../service';

/** Idempotency helpers are injected (platform/idempotency imports `node:crypto`). */
export interface ArchiveIdempotencyKit {
  parseKey(header: string | null): Result<string, AppError>;
  run: typeof runIdempotent;
  store: IdempotencyStore;
}

export interface ArchiveRouteDeps {
  authenticate(request: Request): Promise<Result<AuthContext, AppError>>;
  service: ArchiveService;
  idempotency: ArchiveIdempotencyKit;
  /** Time of the session's last password/MFA authentication (platform `lastAuthenticatedAt(jwt)`), or null. */
  lastAuthenticatedAt(request: Request): Promise<Date | null>;
}

export interface RouteContext {
  params:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>;
}
export type RouteHandler = (request: Request, context: RouteContext) => Promise<Response>;

export interface ArchiveRoutes {
  /** R-1 GET /api/v1/archive/runs */ listRuns: RouteHandler;
  /** R-1 GET /api/v1/archive/runs/{id} */ getRun: RouteHandler;
  /** R-2 POST /api/v1/archive/runs/{id}/backup (IK) */ backup: RouteHandler;
  /** R-2 POST /api/v1/archive/runs/{id}/verify */ verify: RouteHandler;
  /** R-2 POST /api/v1/archive/runs/{id}/restore-test */ restoreTest: RouteHandler;
  /** R-3 POST /api/v1/archive/runs/{id}/retention/start */ startRetention: RouteHandler;
  /** R-4 POST /api/v1/archive/runs/{id}/deletion-requests */ requestDeletion: RouteHandler;
  /** R-5 POST /api/v1/archive/deletion-requests/{id}/approve (RA) */ approveDeletion: RouteHandler;
  /** R-5 POST /api/v1/archive/deletion-requests/{id}/execute (RA) */ executeDeletion: RouteHandler;
}

const ApproveBody = z.object({ confirmation: z.string().min(1).max(200) }).strict();
const UuidParam = z.string().uuid();

async function id<T>(
  context: RouteContext,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<Result<T, AppError>> {
  const raw = (await context.params).id;
  const parsed = schema.safeParse(typeof raw === 'string' ? raw : undefined);
  return parsed.success ? ok(parsed.data) : err(notFound());
}

export function createArchiveRoutes(deps: ArchiveRouteDeps): ArchiveRoutes {
  const { service } = deps;
  const wrap =
    (
      fn: (a: {
        request: Request;
        ctx: AuthContext;
        context: RouteContext;
      }) => ReturnType<Parameters<typeof withApi>[0]>,
    ): RouteHandler =>
    (request, context) =>
      withApi(async ({ request: req }) => {
        const ctx = await deps.authenticate(req);
        if (!ctx.ok) return ctx;
        return fn({ request: req, ctx: ctx.value, context });
      })(request);

  /** Body-less POST (catalog R-2..R-4 define no request body) that runs one lifecycle step on a run. */
  const step = (
    run: (ctx: AuthContext, runId: ArchiveRunId) => ReturnType<ArchiveService['verify']>,
  ): RouteHandler =>
    wrap(async ({ ctx, context }) => {
      const runId = await id<ArchiveRunId>(context, ArchiveRunId);
      if (!runId.ok) return runId;
      const r = await run(ctx, runId.value);
      return r.ok ? ok({ data: r.value }) : r;
    });

  return {
    listRuns: wrap(async ({ request, ctx }) => {
      const q = parseQuery(request.url, PageQuery);
      if (!q.ok) return q;
      const r = await service.listRuns(ctx, q.value);
      return r.ok ? ok({ data: r.value.items, meta: { nextCursor: r.value.nextCursor } }) : r;
    }),

    getRun: wrap(async ({ ctx, context }) => {
      const runId = await id<ArchiveRunId>(context, ArchiveRunId);
      if (!runId.ok) return runId;
      const r = await service.getRun(ctx, runId.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    backup: wrap(async ({ request, ctx, context }) => {
      const runId = await id<ArchiveRunId>(context, ArchiveRunId);
      if (!runId.ok) return runId;
      const key = deps.idempotency.parseKey(request.headers.get('idempotency-key'));
      if (!key.ok) return key;
      const outcome = await deps.idempotency.run<{ runId: string }>({
        store: deps.idempotency.store,
        actorId: ctx.userId,
        scope: `archive.backup:${runId.value}`,
        key: key.value,
        requestBody: {},
        execute: async () => {
          const r = await service.startBackup(ctx, runId.value);
          return r.ok ? ok({ status: 202, body: { runId: runId.value } }) : r;
        },
      });
      if (!outcome.ok) return outcome;
      // The stored body is only the resource id; the (metadata-only) view is always read fresh.
      const view = await service.getRun(ctx, runId.value);
      return view.ok ? ok({ data: view.value, status: 202 }) : view;
    }),

    verify: step((ctx, runId) => service.verify(ctx, runId)),
    restoreTest: step((ctx, runId) => service.restoreTest(ctx, runId)),
    startRetention: step((ctx, runId) => service.startRetention(ctx, runId)),

    requestDeletion: wrap(async ({ ctx, context }) => {
      const runId = await id<ArchiveRunId>(context, ArchiveRunId);
      if (!runId.ok) return runId;
      const r = await service.requestDeletion(ctx, runId.value);
      return r.ok ? ok({ data: r.value, status: 201 }) : r;
    }),

    approveDeletion: wrap(async ({ request, ctx, context }) => {
      const reqId = await id<string>(context, UuidParam);
      if (!reqId.ok) return reqId;
      const body = await parseJsonBody(request, ApproveBody);
      if (!body.ok) return body;
      const r = await service.approveDeletion(ctx, reqId.value, {
        confirmation: body.value.confirmation,
        lastAuthenticatedAt: await deps.lastAuthenticatedAt(request),
      });
      return r.ok ? ok({ data: r.value }) : r;
    }),

    executeDeletion: wrap(async ({ request, ctx, context }) => {
      const reqId = await id<string>(context, UuidParam);
      if (!reqId.ok) return reqId;
      const r = await service.executeDeletion(ctx, reqId.value, {
        lastAuthenticatedAt: await deps.lastAuthenticatedAt(request),
      });
      return r.ok ? ok({ data: r.value }) : r;
    }),
  };
}
