import { ok, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { parseJsonBody, parseQuery, withApi, type ApiOk } from '@/platform/http';
import { AccountListQuery, DirectoryQuery } from './domain/schemas';
import type { IdentityRuntime } from './runtime-types';
import { z } from 'zod';

type RouteParams<P extends string> = { params: Promise<Record<P, string>> };

/**
 * Route-handler adapters for the identity endpoints of API_CONTRACTS.md (I-4 … I-12). They are exported (not mounted):
 * Member 1 owns `src/app/api/v1/**`, so wiring is a one-line re-export per route, for example
 *   `export const GET = createIdentityHandlers(getIdentityRuntime).accounts.list;`
 * Every handler is a thin adapter: parse -> service -> envelope. Authority comes from the server-side session only.
 */
export function createIdentityHandlers(getRuntime: () => Promise<IdentityRuntime>) {
  const withCtx = async <T>(
    fn: (rt: IdentityRuntime, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
    onboarding = false,
  ): Promise<Result<ApiOk<T>, AppError>> => {
    const rt = await getRuntime();
    const ctx = onboarding ? await rt.onboardingContext() : await rt.authContext();
    return ctx.ok ? fn(rt, ctx.value) : ctx;
  };
  const data = <T>(r: Result<T, AppError>, status?: number): Result<ApiOk<T>, AppError> =>
    r.ok ? ok(status === undefined ? { data: r.value } : { data: r.value, status }) : r;
  const withParams =
    <P extends string>(
      name: P,
      run: (id: string, request: Request) => ReturnType<ReturnType<typeof withApi>>,
    ) =>
    async (request: Request, route: RouteParams<P>): Promise<Response> =>
      run((await route.params)[name], request);
  const bodyOf = async (request: Request): Promise<Result<unknown, AppError>> =>
    parseJsonBody(request, z.unknown());

  return {
    me: {
      GET: withApi((_c) => withCtx(async (rt, ctx) => data(await rt.service.getMe(ctx)), true)),
      PATCH: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          return body.ok ? data(await rt.service.updateOwnProfile(ctx, body.value)) : body;
        }, true),
      ),
    },
    directory: {
      GET: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const q = parseQuery(request.url, DirectoryQuery);
          return q.ok ? data(await rt.service.listDirectory(ctx, q.value)) : q;
        }),
      ),
    },
    accounts: {
      list: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const q = parseQuery(request.url, AccountListQuery);
          if (!q.ok) return q;
          const page = await rt.service.listAccounts(ctx, q.value);
          return page.ok
            ? ok({ data: { items: page.value.items }, meta: { nextCursor: page.value.nextCursor } })
            : page;
        }),
      ),
      get: withParams('userId', (id, request) =>
        withApi(() =>
          withCtx(async (rt, ctx) => data(await rt.service.getAccount(ctx, id as never))),
        )(request),
      ),
      setStatus: withParams('userId', (id, request) =>
        withApi(() =>
          withCtx(async (rt, ctx) => {
            const body = await bodyOf(request);
            return body.ok
              ? data(await rt.service.setAccountStatus(ctx, id as never, body.value))
              : body;
          }),
        )(request),
      ),
      changeRole: withParams('userId', (id, request) =>
        withApi(() =>
          withCtx(async (rt, ctx) => {
            const body = await bodyOf(request);
            return body.ok ? data(await rt.service.changeRole(ctx, id as never, body.value)) : body;
          }),
        )(request),
      ),
    },
    admins: {
      permissions: {
        GET: withParams('userId', (id, request) =>
          withApi(() =>
            withCtx(async (rt, ctx) =>
              data(await rt.service.getAdminPermissions(ctx, id as never)),
            ),
          )(request),
        ),
        PUT: withParams('userId', (id, request) =>
          withApi(() =>
            withCtx(async (rt, ctx) => {
              const body = await bodyOf(request);
              return body.ok
                ? data(await rt.service.setAdminPermission(ctx, id as never, body.value))
                : body;
            }),
          )(request),
        ),
      },
    },
    ownership: {
      transfer: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          if (!body.ok) return body;
          return data(
            await rt.service.transferOwnership(ctx, body.value, await rt.lastAuthenticatedAt()),
          );
        }),
      ),
    },
  };
}
