import { z } from 'zod';
import { ok, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { parseJsonBody, withApi, type ApiOk } from '@/platform/http';
import type { ClassroomRuntime } from './runtime-types';

type RouteParams<P extends string> = { params: Promise<Record<P, string>> };

/**
 * Route-handler adapters for the classroom endpoints of API_CONTRACTS.md (C-1 … C-8). Exported, not mounted:
 * Member 1 owns `src/app/api/v1/**`, so wiring is a one-line re-export per route, for example
 *   `export const GET = createClassroomHandlers(getClassroomRuntime).years.list;`
 */
export function createClassroomHandlers(getRuntime: () => Promise<ClassroomRuntime>) {
  const withCtx = async <T>(
    fn: (rt: ClassroomRuntime, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
  ): Promise<Result<ApiOk<T>, AppError>> => {
    const rt = await getRuntime();
    const ctx = await rt.authContext();
    return ctx.ok ? fn(rt, ctx.value) : ctx;
  };
  const data = <T>(r: Result<T, AppError>, status?: number): Result<ApiOk<T>, AppError> =>
    r.ok ? ok(status === undefined ? { data: r.value } : { data: r.value, status }) : r;
  const bodyOf = (request: Request): Promise<Result<unknown, AppError>> =>
    parseJsonBody(request, z.unknown());
  const byId =
    <P extends string>(name: P, run: (id: string, request: Request) => Promise<Response>) =>
    async (request: Request, route: RouteParams<P>): Promise<Response> =>
      run((await route.params)[name], request);
  const writeById = <P extends string>(
    name: P,
    call: (
      rt: ClassroomRuntime,
      ctx: AuthContext,
      id: string,
      body: unknown,
    ) => Promise<Result<unknown, AppError>>,
    status?: number,
  ) =>
    byId(name, (id, request) =>
      withApi(() =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          return body.ok ? data(await call(rt, ctx, id, body.value), status) : body;
        }),
      )(request),
    );
  const readById = <P extends string>(
    name: P,
    call: (
      rt: ClassroomRuntime,
      ctx: AuthContext,
      id: string,
    ) => Promise<Result<unknown, AppError>>,
  ) =>
    byId(name, (id, request) =>
      withApi(() => withCtx(async (rt, ctx) => data(await call(rt, ctx, id))))(request),
    );

  return {
    classroom: {
      GET: withApi(() => withCtx(async (rt, ctx) => data(await rt.service.getClassroom(ctx)))),
      PATCH: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          return body.ok ? data(await rt.service.updateClassroom(ctx, body.value)) : body;
        }),
      ),
    },
    years: {
      list: withApi(() => withCtx(async (rt, ctx) => data(await rt.service.listYears(ctx)))),
      create: withApi(({ request }) =>
        withCtx(async (rt, ctx) => {
          const body = await bodyOf(request);
          return body.ok ? data(await rt.service.createYear(ctx, body.value), 201) : body;
        }),
      ),
      update: writeById('yearId', (rt, ctx, id, body) => rt.service.updateYear(ctx, id, body)),
      activate: readById('yearId', (rt, ctx, id) => rt.service.activateYear(ctx, id)),
      memberships: {
        list: readById('yearId', (rt, ctx, id) => rt.service.listMemberships(ctx, id)),
        add: writeById(
          'yearId',
          (rt, ctx, id, body) => rt.service.addMembership(ctx, id, body),
          201,
        ),
      },
      subjects: {
        list: readById('yearId', (rt, ctx, id) => rt.service.listSubjects(ctx, id)),
        create: writeById(
          'yearId',
          (rt, ctx, id, body) => rt.service.createSubject(ctx, id, body),
          201,
        ),
      },
    },
    me: {
      years: withApi(() => withCtx(async (rt, ctx) => data(await rt.service.listMyYears(ctx)))),
    },
    memberships: {
      end: writeById('membershipId', (rt, ctx, id, body) =>
        rt.service.endMembership(ctx, id, body),
      ),
    },
    subjects: {
      update: writeById('subjectId', (rt, ctx, id, body) =>
        rt.service.updateSubject(ctx, id, body),
      ),
      enrollments: {
        put: writeById('subjectId', (rt, ctx, id, body) =>
          rt.service.setEnrollments(ctx, id, body),
        ),
      },
    },
  };
}
