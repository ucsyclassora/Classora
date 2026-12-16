/** Framework-neutral handlers for S-1 ... S-4. Route files: docs/proposals/member-5/API_WIRING.md. */
import { z } from 'zod';
import {
  CreateReminder,
  EventId,
  err,
  ok,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import { parseJsonBody, parseQuery, withApi, type ApiOk } from '@/platform/http';
import { CreateEventRequest, EventRangeQuery, RsvpRequest, UpdateEventRequest } from './schemas';
import type { ScheduleService } from './service';

export type ScheduleRequestDeps = () => Promise<{
  authz: Pick<AuthorizationService, 'getContext'>;
  schedule: ScheduleService;
}>;

export function createScheduleHandlers(resolve: ScheduleRequestDeps) {
  const handle = <T>(
    request: Request,
    run: (schedule: ScheduleService, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
  ): Promise<Response> =>
    withApi<T>(async () => {
      const { authz, schedule } = await resolve();
      const ctx = await authz.getContext(request);
      return ctx.ok ? run(schedule, ctx.value) : ctx;
    })(request);

  const eventId = (raw: string) => EventId.safeParse(raw);

  return {
    listEvents: (request: Request) =>
      handle(request, async (schedule, ctx) => {
        const query = parseQuery(request.url, EventRangeQuery);
        if (!query.ok) return query;
        const result = await schedule.listEvents(ctx, query.value);
        return result.ok ? ok({ data: { items: result.value } }) : result;
      }),

    getEvent: (request: Request, params: { id: string }) =>
      handle(request, async (schedule, ctx) => {
        const id = eventId(params.id);
        if (!id.success) return err(notFound());
        const result = await schedule.getEvent(ctx, id.data);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    createEvent: (request: Request) =>
      handle(request, async (schedule, ctx) => {
        const body = await parseJsonBody(request, CreateEventRequest);
        if (!body.ok) return body;
        const result = await schedule.createEvent(ctx, {
          ...body.value,
          subjectId: body.value.subjectId ?? null,
          description: body.value.description ?? null,
          allDay: body.value.allDay ?? false,
        });
        return result.ok ? ok({ data: result.value, status: 201 }) : result;
      }),

    updateEvent: (request: Request, params: { id: string }) =>
      handle(request, async (schedule, ctx) => {
        const id = eventId(params.id);
        if (!id.success) return err(notFound());
        const body = await parseJsonBody(request, UpdateEventRequest);
        if (!body.ok) return body;
        const result = await schedule.updateEvent(ctx, id.data, body.value);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    cancelEvent: (request: Request, params: { id: string }) =>
      handle(request, async (schedule, ctx) => {
        const id = eventId(params.id);
        if (!id.success) return err(notFound());
        const result = await schedule.cancelEvent(ctx, id.data);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    setRsvp: (request: Request, params: { id: string }) =>
      handle(request, async (schedule, ctx) => {
        const id = eventId(params.id);
        if (!id.success) return err(notFound());
        const body = await parseJsonBody(request, RsvpRequest);
        if (!body.ok) return body;
        const result = await schedule.setRsvp(ctx, id.data, body.value.rsvp);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    listReminders: (request: Request) =>
      handle(request, async (schedule, ctx) => {
        const result = await schedule.listReminders(ctx);
        return result.ok ? ok({ data: { items: result.value } }) : result;
      }),

    createReminder: (request: Request) =>
      handle(request, async (schedule, ctx) => {
        const body = await parseJsonBody(request, CreateReminder);
        if (!body.ok) return body;
        const result = await schedule.createReminder(ctx, body.value);
        if (!result.ok) return result;
        return ok({ data: result.value.reminder, status: result.value.created ? 201 : 200 });
      }),

    deleteReminder: (request: Request, params: { id: string }) =>
      handle(request, async (schedule, ctx) => {
        const id = z.string().uuid().safeParse(params.id);
        if (!id.success) return err(notFound());
        const result = await schedule.cancelReminder(ctx, id.data);
        return result.ok ? ok({ noContent: true as const }) : result;
      }),
  };
}
