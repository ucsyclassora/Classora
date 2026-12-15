import { z } from 'zod';
import {
  FileId,
  FolderId,
  InitUploadRequest,
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type InitUploadResponse,
  type Result,
} from '@/shared/contracts';
import { jsonError, parseJsonBody, parseQuery, resolveRequestId, withApi } from '@/platform/http';
import { notFound } from '@/platform/authz';
import type { IdempotencyStore, runIdempotent } from '@/platform/idempotency';
import { IDEMPOTENT_SCOPES } from '../domain/policy';
import {
  CreateFolderRequest,
  InitVersionRequest,
  ListFilesQuery,
  ListFoldersQuery,
  SetSharesRequest,
  UpdateFileRequest,
  UpdateFolderRequest,
} from '../schemas';
import type { FilesService } from '../service/files-service';
import type { FolderService } from '../service/folder-service';
import { downloadHeaders, parseRange } from './download-headers';

/**
 * Idempotency helpers are INJECTED (the platform module imports `node:crypto`; keeping it out of this
 * barrel's runtime graph keeps the module index safe to import from client bundles).
 */
export interface IdempotencyKit {
  parseKey(header: string | null): Result<string, AppError>;
  run: typeof runIdempotent;
  store: IdempotencyStore;
}

export interface FilesRouteDeps {
  /** Server-side AuthContext resolution (`getAuthorizationService().getContext`). Never client-supplied. */
  authenticate(request: Request): Promise<Result<AuthContext, AppError>>;
  files: FilesService;
  folders: FolderService;
  idempotency: IdempotencyKit;
}

/** Next.js 15 route context: `params` may be a promise. */
export interface RouteContext {
  params:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>;
}
export type RouteHandler = (request: Request, context: RouteContext) => Promise<Response>;

export interface FilesRoutes {
  /** F-1 POST /api/v1/files/uploads (IK) */ initUpload: RouteHandler;
  /** F-2 POST /api/v1/files/uploads/{uploadId}/complete */ completeUpload: RouteHandler;
  /** F-3 DELETE /api/v1/files/uploads/{uploadId} */ cancelUpload: RouteHandler;
  /** F-4 GET /api/v1/files */ listFiles: RouteHandler;
  /** F-4 GET /api/v1/files/{id} */ getFile: RouteHandler;
  /** F-5 GET /api/v1/files/{id}/download */ download: RouteHandler;
  /** F-6 PATCH /api/v1/files/{id} */ patchFile: RouteHandler;
  /** F-6 DELETE /api/v1/files/{id} (soft) */ deleteFile: RouteHandler;
  /** F-7 POST /api/v1/files/{id}/versions (IK) */ initVersion: RouteHandler;
  /** F-8 PUT /api/v1/files/{id}/shares */ putFileShares: RouteHandler;
  /** PROPOSED (not in catalog): GET /api/v1/files/{id}/shares */ getFileShares: RouteHandler;
  /** F-9 GET /api/v1/folders */ listFolders: RouteHandler;
  /** F-9 POST /api/v1/folders */ createFolder: RouteHandler;
  /** F-9 PATCH /api/v1/folders/{id} */ patchFolder: RouteHandler;
  /** F-9 DELETE /api/v1/folders/{id} */ deleteFolder: RouteHandler;
  /** F-8 PUT /api/v1/folders/{id}/shares */ putFolderShares: RouteHandler;
  /** PROPOSED (not in catalog): GET /api/v1/folders/{id}/shares */ getFolderShares: RouteHandler;
}

const UploadIdParam = z.string().uuid();
const InitUploadBody = InitUploadRequest;
const CREATED = 201;

async function param(context: RouteContext, name: string): Promise<string | undefined> {
  const value = (await context.params)[name];
  return typeof value === 'string' ? value : undefined;
}

/** Malformed ids are indistinguishable from unknown ones: 404, never a validation hint. */
async function idParam<T>(
  context: RouteContext,
  name: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<Result<T, AppError>> {
  const raw = await param(context, name);
  const parsed = schema.safeParse(raw);
  return parsed.success ? ok(parsed.data) : err(notFound());
}

export function createFilesRoutes(deps: FilesRouteDeps): FilesRoutes {
  const { files, folders } = deps;
  const wrap =
    (
      fn: (args: {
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

  /** Idempotent session creation shared by F-1 and F-7. */
  async function idempotentInit(args: {
    request: Request;
    ctx: AuthContext;
    scope: string;
    requestBody: unknown;
    create: () => Promise<Result<InitUploadResponse, AppError>>;
  }): Promise<Result<{ data: InitUploadResponse; status: number }, AppError>> {
    const key = deps.idempotency.parseKey(args.request.headers.get('idempotency-key'));
    if (!key.ok) return key;
    let fresh: InitUploadResponse | null = null;
    const outcome = await deps.idempotency.run<{ uploadId: string }>({
      store: deps.idempotency.store,
      actorId: args.ctx.userId,
      scope: args.scope,
      key: key.value,
      requestBody: args.requestBody,
      execute: async () => {
        const created = await args.create();
        if (!created.ok) return created;
        fresh = created.value;
        // Only the resource id is stored: the upload URL is a secret and is re-derived on replay.
        return ok({ status: CREATED, body: { uploadId: created.value.uploadId } });
      },
    });
    if (!outcome.ok) return outcome;
    if (!outcome.value.replayed && fresh !== null) return ok({ data: fresh, status: CREATED });
    const resumed = await files.resumeUpload(args.ctx, outcome.value.body.uploadId);
    return resumed.ok ? ok({ data: resumed.value, status: CREATED }) : resumed;
  }

  return {
    initUpload: wrap(async ({ request, ctx }) => {
      const body = await parseJsonBody(request, InitUploadBody);
      if (!body.ok) return body;
      const r = await idempotentInit({
        request,
        ctx,
        scope: IDEMPOTENT_SCOPES.initUpload,
        requestBody: body.value,
        create: () => files.initUpload(ctx, body.value),
      });
      return r.ok ? ok({ data: r.value.data, status: r.value.status }) : r;
    }),

    initVersion: wrap(async ({ request, ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const body = await parseJsonBody(request, InitVersionRequest);
      if (!body.ok) return body;
      const r = await idempotentInit({
        request,
        ctx,
        scope: `${IDEMPOTENT_SCOPES.newVersion}:${id.value}`,
        requestBody: body.value,
        create: () => files.initVersion(ctx, id.value, body.value),
      });
      return r.ok ? ok({ data: r.value.data, status: r.value.status }) : r;
    }),

    completeUpload: wrap(async ({ ctx, context }) => {
      const id = await idParam<string>(context, 'uploadId', UploadIdParam);
      if (!id.ok) return id;
      const r = await files.completeUpload(ctx, id.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    cancelUpload: wrap(async ({ ctx, context }) => {
      const id = await idParam<string>(context, 'uploadId', UploadIdParam);
      if (!id.ok) return id;
      const r = await files.cancelUpload(ctx, id.value);
      return r.ok ? ok({ noContent: true as const }) : r;
    }),

    listFiles: wrap(async ({ request, ctx }) => {
      const query = parseQuery(request.url, ListFilesQuery);
      if (!query.ok) return query;
      const r = await files.listFiles(ctx, query.value);
      return r.ok ? ok({ data: r.value.items, meta: { nextCursor: r.value.nextCursor } }) : r;
    }),

    getFile: wrap(async ({ ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const r = await files.getFile(ctx, id.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    async download(request, context) {
      const requestId = resolveRequestId(request.headers);
      try {
        const ctx = await deps.authenticate(request);
        if (!ctx.ok) return jsonError(ctx.error, requestId);
        const id = await idParam<FileId>(context, 'id', FileId);
        if (!id.ok) return jsonError(id.error, requestId);
        // Size is needed to resolve suffix ranges; `getFile` also performs the (404-on-deny) authorization.
        const meta = await files.getFile(ctx.value, id.value);
        if (!meta.ok) return jsonError(meta.error, requestId);
        const range = parseRange(request.headers.get('range'), meta.value.sizeBytes);
        if (range.kind === 'unsatisfiable') {
          const res = jsonError(
            appError('VALIDATION_FAILED', 'validation.failed', {
              details: [{ path: 'Range', issue: 'unsatisfiable' }],
            }),
            requestId,
          );
          const headers = new Headers(res.headers);
          headers.set('Content-Range', `bytes */${String(meta.value.sizeBytes)}`);
          return new Response(res.body, { status: 416, headers });
        }
        // Authorization is re-evaluated inside openDownload: it is NEVER cached from the call above.
        const plan = await files.openDownload(
          ctx.value,
          id.value,
          range.kind === 'range' ? range.range : undefined,
        );
        if (!plan.ok) return jsonError(plan.error, requestId);
        return new Response(plan.value.stream.body, {
          status: plan.value.stream.status,
          headers: downloadHeaders({
            requestId,
            contentType: plan.value.contentType,
            fileName: plan.value.fileName,
            inline: plan.value.inline,
            etag: plan.value.etag,
            contentLength: plan.value.stream.contentLength,
            contentRange: plan.value.stream.contentRange,
          }),
        });
      } catch {
        return jsonError(appError('INTERNAL', 'error.internal'), requestId);
      }
    },

    patchFile: wrap(async ({ request, ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const body = await parseJsonBody(request, UpdateFileRequest);
      if (!body.ok) return body;
      const r = await files.updateFile(ctx, id.value, body.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    deleteFile: wrap(async ({ ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const r = await files.deleteFile(ctx, id.value);
      return r.ok ? ok({ noContent: true as const }) : r;
    }),

    putFileShares: wrap(async ({ request, ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const body = await parseJsonBody(request, SetSharesRequest);
      if (!body.ok) return body;
      const r = await files.setShares(ctx, id.value, body.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    getFileShares: wrap(async ({ ctx, context }) => {
      const id = await idParam<FileId>(context, 'id', FileId);
      if (!id.ok) return id;
      const r = await files.listShares(ctx, id.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    listFolders: wrap(async ({ request, ctx }) => {
      const query = parseQuery(request.url, ListFoldersQuery);
      if (!query.ok) return query;
      const r = await folders.listFolders(ctx, query.value);
      return r.ok ? ok({ data: r.value.items, meta: { nextCursor: r.value.nextCursor } }) : r;
    }),

    createFolder: wrap(async ({ request, ctx }) => {
      const body = await parseJsonBody(request, CreateFolderRequest);
      if (!body.ok) return body;
      const r = await folders.createFolder(ctx, body.value);
      return r.ok ? ok({ data: r.value, status: CREATED }) : r;
    }),

    patchFolder: wrap(async ({ request, ctx, context }) => {
      const id = await idParam<FolderId>(context, 'id', FolderId);
      if (!id.ok) return id;
      const body = await parseJsonBody(request, UpdateFolderRequest);
      if (!body.ok) return body;
      const r = await folders.updateFolder(ctx, id.value, body.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    deleteFolder: wrap(async ({ ctx, context }) => {
      const id = await idParam<FolderId>(context, 'id', FolderId);
      if (!id.ok) return id;
      const r = await folders.deleteFolder(ctx, id.value);
      return r.ok ? ok({ noContent: true as const }) : r;
    }),

    putFolderShares: wrap(async ({ request, ctx, context }) => {
      const id = await idParam<FolderId>(context, 'id', FolderId);
      if (!id.ok) return id;
      const body = await parseJsonBody(request, SetSharesRequest);
      if (!body.ok) return body;
      const r = await folders.setShares(ctx, id.value, body.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),

    getFolderShares: wrap(async ({ ctx, context }) => {
      const id = await idParam<FolderId>(context, 'id', FolderId);
      if (!id.ok) return id;
      const r = await folders.listShares(ctx, id.value);
      return r.ok ? ok({ data: r.value }) : r;
    }),
  };
}
