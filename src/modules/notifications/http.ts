/** Framework-neutral handlers for T-1 ... T-4. Route files: docs/proposals/member-5/API_WIRING.md. */
import {
  ok,
  PageQuery,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { parseIdempotencyKey } from '@/platform/idempotency';
import { parseJsonBody, parseQuery, withApi, type ApiOk } from '@/platform/http';
import {
  AnnouncementRequest,
  MarkNotificationsReadRequest,
  PutPreferencesRequest,
} from './schemas';
import type { NotificationService } from './service';

export type NotificationRequestDeps = () => Promise<{
  authz: Pick<AuthorizationService, 'getContext'>;
  notifications: NotificationService;
}>;

export function createNotificationHandlers(resolve: NotificationRequestDeps) {
  const handle = <T>(
    request: Request,
    run: (service: NotificationService, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
  ): Promise<Response> =>
    withApi<T>(async () => {
      const { authz, notifications } = await resolve();
      const ctx = await authz.getContext(request);
      return ctx.ok ? run(notifications, ctx.value) : ctx;
    })(request);

  return {
    list: (request: Request) =>
      handle(request, async (service, ctx) => {
        const query = parseQuery(request.url, PageQuery.strict());
        if (!query.ok) return query;
        const result = await service.list(ctx, {
          cursor: query.value.cursor,
          limit: query.value.limit ?? 30,
        });
        if (!result.ok) return result;
        const { items, nextCursor } = result.value;
        return ok({ data: { items }, meta: { nextCursor } });
      }),

    unreadCount: (request: Request) =>
      handle(request, async (service, ctx) => {
        const result = await service.unreadCount(ctx);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    markRead: (request: Request) =>
      handle(request, async (service, ctx) => {
        const body = await parseJsonBody(request, MarkNotificationsReadRequest);
        if (!body.ok) return body;
        const result = await service.markRead(ctx, body.value);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    getPreferences: (request: Request) =>
      handle(request, async (service, ctx) => {
        const result = await service.getPreferences(ctx);
        return result.ok ? ok({ data: { items: result.value } }) : result;
      }),

    putPreferences: (request: Request) =>
      handle(request, async (service, ctx) => {
        const body = await parseJsonBody(request, PutPreferencesRequest);
        if (!body.ok) return body;
        const result = await service.putPreferences(ctx, body.value.items);
        return result.ok ? ok({ data: { items: result.value } }) : result;
      }),

    announce: (request: Request) =>
      handle(request, async (service, ctx) => {
        const body = await parseJsonBody(request, AnnouncementRequest);
        if (!body.ok) return body;
        const header = request.headers.get('Idempotency-Key');
        let key: string | null = null;
        if (header !== null) {
          const parsed = parseIdempotencyKey(header);
          if (!parsed.ok) return parsed;
          key = parsed.value;
        }
        const result = await service.announce(ctx, body.value, key);
        if (!result.ok) return result;
        const { announcementId, recipients } = result.value;
        return ok({ data: { announcementId, recipients }, status: 201 });
      }),
  };
}
