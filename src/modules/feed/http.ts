import { z } from 'zod';
import { ok, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { parseJsonBody, parseQuery, withApi, type ApiOk } from '@/platform/http';
import type { FeedRuntime } from './runtime-types';
import { FeedListQuery } from './service';

type RouteParams<P extends string> = { params: Promise<Record<P, string>> };
const NOTEPAD_BODY_MAX_BYTES = 128 * 1024; // 20 000 Burmese characters are ~60 KB of UTF-8, more than the 64 KB default.

/**
 * Route handlers for the home feed, announcements and the personal notepad. Thin adapters: parse -> service -> envelope.
 * Mounted from `src/app/api/v1/{feed,announcements,me/notepad}`.
 */
export function createFeedHandlers(getRuntime: () => Promise<FeedRuntime>) {
  const withCtx = async <T>(
    fn: (rt: FeedRuntime, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
  ): Promise<Result<ApiOk<T>, AppError>> => {
    const rt = await getRuntime();
    const ctx = await rt.authContext();
    return ctx.ok ? fn(rt, ctx.value) : ctx;
  };
  const data = <T>(r: Result<T, AppError>, status?: number): Result<ApiOk<T>, AppError> =>
    r.ok ? ok(status === undefined ? { data: r.value } : { data: r.value, status }) : r;
  const page = <T>(
    r: Result<{ items: T[]; nextCursor: string | null }, AppError>,
  ): Result<ApiOk<{ items: T[] }>, AppError> =>
    r.ok ? ok({ data: { items: r.value.items }, meta: { nextCursor: r.value.nextCursor } }) : r;
  const bodyOf = (request: Request, maxBytes?: number): Promise<Result<unknown, AppError>> =>
    parseJsonBody(request, z.unknown(), maxBytes === undefined ? {} : { maxBytes });

  return {
    feed: {
      GET: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const q = parseQuery(request.url, FeedListQuery);
          return q.ok ? page(await rt.service.getFeed(ctx, q.value)) : q;
        }),
      ),
      detail: async (request: Request, route: RouteParams<'kind' | 'id'>): Promise<Response> => {
        const { kind, id } = await route.params;
        return withApi(() =>
          withCtx(async (rt, ctx) => data(await rt.service.getFeedDetail(ctx, kind, id))),
        )(request);
      },
    },
    announcements: {
      GET: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const q = parseQuery(
            request.url,
            FeedListQuery.extend({ limit: z.coerce.number().int().min(1).max(100).default(50) }),
          );
          return q.ok ? page(await rt.service.listAnnouncements(ctx, q.value)) : q;
        }),
      ),
      POST: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          return body.ok ? data(await rt.service.createAnnouncement(ctx, body.value), 201) : body;
        }),
      ),
      PATCH: async (request: Request, route: RouteParams<'id'>): Promise<Response> => {
        const { id } = await route.params;
        return withApi(() =>
          withCtx(async (rt, ctx) => {
            const body = await bodyOf(request);
            return body.ok ? data(await rt.service.updateAnnouncement(ctx, id, body.value)) : body;
          }),
        )(request);
      },
      DELETE: async (request: Request, route: RouteParams<'id'>): Promise<Response> => {
        const { id } = await route.params;
        return withApi(() =>
          withCtx(async (rt, ctx) => data(await rt.service.deleteAnnouncement(ctx, id))),
        )(request);
      },
    },
    notepad: {
      GET: withApi(() => withCtx(async (rt, ctx) => data(await rt.service.getNotepad(ctx)))),
      PUT: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request, NOTEPAD_BODY_MAX_BYTES);
          return body.ok ? data(await rt.service.saveNotepad(ctx, body.value)) : body;
        }),
      ),
    },
  };
}
