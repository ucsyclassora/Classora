import {
  appError,
  err,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type CalendarEvent,
  type ClassroomPort,
  type CreateReminder,
  type EventBus,
  type EventId,
  type Result,
  type UserId,
  type AcademicYearId,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import type {
  AssignmentReadPort,
  EventRecord,
  JobScheduler,
  ReminderNotifier,
  ReminderRecord,
  ScheduleDirectory,
  ScheduleRepository,
} from './ports';
import {
  MAX_RANGE_DAYS,
  type CreateEventRequest,
  type Reminder,
  type RsvpValue,
  type UpdateEventRequest,
} from './schemas';
import { isLocalMidnight } from './time';
import { canSeeEvent } from './visibility';

export const REMINDER_JOB_TYPE = 'schedule.reminder.deliver';

export interface ScheduleServiceDeps {
  repo: ScheduleRepository;
  classroom: ClassroomPort;
  directory: ScheduleDirectory;
  authz: Pick<AuthorizationService, 'requireApproved' | 'requirePermission' | 'assertYearWritable'>;
  assignments: AssignmentReadPort;
  jobs: JobScheduler;
  notifier: ReminderNotifier;
  audit: AuditService;
  events: EventBus;
  now: () => Date;
  newId: () => string;
}

const invalid = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });

const publicEvent = ({ createdBy: _by, createdAt: _at, ...event }: EventRecord): CalendarEvent =>
  event;
const publicReminder = ({
  id,
  eventId,
  assignmentId,
  remindAt,
  state,
}: ReminderRecord): Reminder => ({ id, eventId, assignmentId, remindAt, state });

export function createScheduleService(deps: ScheduleServiceDeps) {
  const { repo, classroom, directory, authz, assignments, jobs, notifier, audit, events } = deps;
  const { now, newId } = deps;

  const visible = async (ctx: AuthContext, id: EventId): Promise<Result<EventRecord, AppError>> => {
    const approved = authz.requireApproved(ctx);
    if (!approved.ok) return approved;
    const event = await repo.getEvent(id);
    if (event === null || !(await canSeeEvent(deps, ctx.userId, event))) return err(notFound());
    return ok(event);
  };

  /**
   * For writes: `events.manage`. Invited events are additionally private to their participants,
   * so a manager outside the list gets NOT_FOUND.
   */
  const manageable = async (
    ctx: AuthContext,
    id: EventId,
  ): Promise<Result<EventRecord, AppError>> => {
    const permitted = authz.requirePermission(ctx, 'events.manage');
    if (!permitted.ok) return permitted;
    const event = await repo.getEvent(id);
    if (event === null) return err(notFound());
    if (event.visibility === 'invited' && !(await canSeeEvent(deps, ctx.userId, event))) {
      return err(notFound());
    }
    const writable = await authz.assertYearWritable(event.academicYearId);
    return writable.ok ? ok(event) : writable;
  };

  const validateShape = async (
    year: AcademicYearId,
    event: Pick<CalendarEvent, 'startsAt' | 'endsAt' | 'allDay' | 'visibility' | 'subjectId'>,
    participantIds: readonly UserId[] | undefined,
  ): Promise<Result<void, AppError>> => {
    if (Date.parse(event.endsAt) < Date.parse(event.startsAt)) {
      return err(invalid('endsAt', 'before_start'));
    }
    if (event.allDay) {
      if (!isLocalMidnight(event.startsAt)) return err(invalid('startsAt', 'not_midnight'));
      if (!isLocalMidnight(event.endsAt)) return err(invalid('endsAt', 'not_midnight'));
      if (event.endsAt === event.startsAt) return err(invalid('endsAt', 'before_start'));
    }
    if (event.visibility === 'subject' && event.subjectId === null) {
      return err(invalid('subjectId', 'required'));
    }
    if (event.subjectId !== null) {
      const subject = await directory.getSubject(event.subjectId);
      if (subject === null || subject.academicYearId !== year) {
        return err(invalid('subjectId', 'not_in_year'));
      }
    }
    if (participantIds !== undefined) {
      if (event.visibility !== 'invited') return err(invalid('participantIds', 'not_allowed'));
      for (const user of participantIds) {
        if (!(await directory.isApproved(user)) || !(await classroom.isCurrentMember(user, year))) {
          return err(invalid('participantIds', 'ineligible'));
        }
      }
    }
    return ok(undefined);
  };

  const cancelReminders = async (eventId: EventId): Promise<void> => {
    for (const r of await repo.listRemindersForEvent(eventId)) {
      await repo.transitionReminder(r.id, 'scheduled', 'cancelled');
    }
  };

  return {
    /** S-1 list: active-year events the caller can see. */
    async listEvents(
      ctx: AuthContext,
      range: { from: string; to: string },
    ): Promise<Result<CalendarEvent[], AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const span = Date.parse(range.to) - Date.parse(range.from);
      if (span <= 0 || span > MAX_RANGE_DAYS * 86_400_000) {
        return err(invalid('to', 'invalid_range'));
      }
      const year = await classroom.getActiveYear();
      if (year === null) return ok([]);
      const found: CalendarEvent[] = [];
      for (const event of await repo.listEvents(year.id, range.from, range.to)) {
        if (await canSeeEvent(deps, ctx.userId, event)) found.push(publicEvent(event));
      }
      return ok(found.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
    },

    async getEvent(ctx: AuthContext, id: EventId): Promise<Result<CalendarEvent, AppError>> {
      const event = await visible(ctx, id);
      return event.ok ? ok(publicEvent(event.value)) : event;
    },

    /** S-2 create. The creator of an invited event is always a participant. */
    async createEvent(
      ctx: AuthContext,
      input: CreateEventRequest,
    ): Promise<Result<CalendarEvent, AppError>> {
      const permitted = authz.requirePermission(ctx, 'events.manage');
      if (!permitted.ok) return permitted;
      const year = await classroom.getActiveYear();
      if (year === null) return err(appError('PRECONDITION_FAILED', 'schedule.no_active_year'));
      const writable = await authz.assertYearWritable(year.id);
      if (!writable.ok) return writable;
      if (input.visibility === 'invited' && input.participantIds === undefined) {
        return err(invalid('participantIds', 'required'));
      }
      const valid = await validateShape(year.id, input, input.participantIds);
      if (!valid.ok) return valid;
      const { participantIds, ...fields } = input;
      const record: EventRecord = {
        ...fields,
        id: newId() as EventId,
        academicYearId: year.id,
        cancelledAt: null,
        createdBy: ctx.userId,
        createdAt: now().toISOString(),
      };
      await repo.insertEvent(record);
      if (participantIds !== undefined) {
        await repo.replaceParticipants(
          record.id,
          [...new Set([ctx.userId, ...participantIds])],
          ctx.userId,
        );
      }
      await events.publish({ type: 'event.created', eventId: record.id, academicYearId: year.id });
      return ok(publicEvent(record));
    },

    async updateEvent(
      ctx: AuthContext,
      id: EventId,
      patch: UpdateEventRequest,
    ): Promise<Result<CalendarEvent, AppError>> {
      const found = await manageable(ctx, id);
      if (!found.ok) return found;
      const current = found.value;
      if (current.cancelledAt !== null) {
        return err(appError('CONFLICT', 'schedule.event_cancelled'));
      }
      const { participantIds, ...changes } = patch;
      const next = { ...current };
      for (const [key, v] of Object.entries(changes)) {
        if (v !== undefined) Object.assign(next, { [key]: v });
      }
      const becomesInvited = next.visibility === 'invited' && current.visibility !== 'invited';
      if (becomesInvited && participantIds === undefined) {
        return err(invalid('participantIds', 'required'));
      }
      const valid = await validateShape(current.academicYearId, next, participantIds);
      if (!valid.ok) return valid;
      // Replace the list BEFORE the event turns private, so earlier RSVP rows cannot grant access.
      if (participantIds !== undefined) {
        await repo.replaceParticipants(
          id,
          [...new Set([ctx.userId, ...participantIds])],
          ctx.userId,
        );
      }
      await repo.updateEvent(next);
      return ok(publicEvent(next));
    },

    /** Idempotent: cancelling twice returns the current state and audits once. */
    async cancelEvent(ctx: AuthContext, id: EventId): Promise<Result<CalendarEvent, AppError>> {
      const found = await manageable(ctx, id);
      if (!found.ok) return found;
      let event = found.value;
      if (event.cancelledAt === null) {
        await audit.record(ctx, {
          action: 'event.cancelled',
          targetType: 'event',
          targetId: id,
          academicYearId: event.academicYearId,
        });
        event = { ...event, cancelledAt: now().toISOString() };
        await repo.updateEvent(event);
      }
      await cancelReminders(id);
      return ok(publicEvent(event));
    },

    /** S-3 */
    async setRsvp(
      ctx: AuthContext,
      id: EventId,
      rsvp: RsvpValue,
    ): Promise<Result<{ rsvp: RsvpValue }, AppError>> {
      const found = await visible(ctx, id);
      if (!found.ok) return found;
      const writable = await authz.assertYearWritable(found.value.academicYearId);
      if (!writable.ok) return writable;
      if (found.value.cancelledAt !== null) {
        return err(appError('CONFLICT', 'schedule.event_cancelled'));
      }
      await repo.upsertRsvp(id, ctx.userId, rsvp);
      return ok({ rsvp });
    },

    /** S-4 list: own reminders only. */
    async listReminders(ctx: AuthContext): Promise<Result<Reminder[], AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const mine = await repo.listRemindersForUser(ctx.userId);
      return ok(mine.filter((r) => r.state !== 'cancelled').map(publicReminder));
    },

    /** S-4 create: naturally idempotent on (user, target, remindAt). */
    async createReminder(
      ctx: AuthContext,
      input: CreateReminder,
    ): Promise<Result<{ reminder: Reminder; created: boolean }, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      let yearId: AcademicYearId;
      if (input.eventId !== undefined) {
        const event = await visible(ctx, input.eventId);
        if (!event.ok) return event;
        if (event.value.cancelledAt !== null) {
          return err(appError('CONFLICT', 'schedule.event_cancelled'));
        }
        yearId = event.value.academicYearId;
      } else {
        const assignment =
          input.assignmentId === undefined
            ? null
            : await assignments.describeForUser(ctx.userId, input.assignmentId);
        if (assignment === null) return err(notFound());
        yearId = assignment.academicYearId;
      }
      const writable = await authz.assertYearWritable(yearId);
      if (!writable.ok) return writable;
      const remindAt = new Date(input.remindAt).toISOString();
      if (Date.parse(remindAt) <= now().getTime()) return err(invalid('remindAt', 'in_past'));

      const target = input.eventId ?? input.assignmentId ?? '';
      const kind = input.eventId !== undefined ? 'event' : 'assignment';
      const inserted = await repo.insertReminderIfAbsent({
        id: newId(),
        userId: ctx.userId,
        eventId: input.eventId ?? null,
        assignmentId: input.assignmentId ?? null,
        remindAt,
        state: 'scheduled',
        dedupeKey: `${kind}:${target}:${remindAt}`,
        createdAt: now().toISOString(),
      });
      let record = inserted.record;
      let created = inserted.created;
      if (record.state === 'cancelled') {
        await repo.transitionReminder(record.id, 'cancelled', 'scheduled');
        record = { ...record, state: 'scheduled' };
        created = true;
      }
      // Always enqueue: heals a crash between insert and enqueue; duplicates are no-ops.
      await jobs.enqueue({
        jobType: REMINDER_JOB_TYPE,
        dedupeKey: `${record.id}:${remindAt}`,
        runAt: remindAt,
        payload: { reminderId: record.id },
      });
      return ok({ reminder: publicReminder(record), created });
    },

    async cancelReminder(ctx: AuthContext, id: string): Promise<Result<void, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const reminder = await repo.getReminder(id);
      if (reminder === null || reminder.userId !== ctx.userId) return err(notFound());
      await repo.transitionReminder(id, 'scheduled', 'cancelled');
      return ok(undefined);
    },

    /**
     * Job body. Safe to run any number of times: the notifier dedupes per reminder and the state
     * change is compare-and-set. Eligibility is re-checked at delivery time.
     */
    async deliverReminder(id: string): Promise<'sent' | 'cancelled' | 'noop'> {
      const r = await repo.getReminder(id);
      if (r === null || r.state !== 'scheduled') return 'noop';
      if (Date.parse(r.remindAt) > now().getTime()) throw new Error('reminder is not due yet');

      let eligible = await directory.isApproved(r.userId);
      let entityType: 'event' | 'assignment' = 'event';
      let entityId = '';
      if (r.eventId !== null) {
        const event = await repo.getEvent(r.eventId);
        entityId = r.eventId;
        eligible =
          eligible &&
          event !== null &&
          event.cancelledAt === null &&
          Date.parse(event.endsAt) >= now().getTime() &&
          (await classroom.isYearWritable(event.academicYearId)) &&
          (await canSeeEvent(deps, r.userId, event));
      } else if (r.assignmentId !== null) {
        entityType = 'assignment';
        entityId = r.assignmentId;
        const found = eligible ? await assignments.describeForUser(r.userId, r.assignmentId) : null;
        eligible = found !== null && (await classroom.isYearWritable(found.academicYearId));
      } else {
        eligible = false;
      }

      if (!eligible) {
        await repo.transitionReminder(id, 'scheduled', 'cancelled');
        return 'cancelled';
      }
      await notifier.reminderDue({ recipientId: r.userId, reminderId: id, entityType, entityId });
      await repo.transitionReminder(id, 'scheduled', 'sent');
      return 'sent';
    },

    /** For `year.archived`: pending reminders of that year are cancelled, never sent. */
    async cancelRemindersForYear(year: AcademicYearId): Promise<void> {
      const all = await repo.listEvents(
        year,
        '0000-01-01T00:00:00.000Z',
        '9999-12-31T00:00:00.000Z',
      );
      for (const event of all) await cancelReminders(event.id);
    },

    /** Audience of `event.created` (creator excluded). Ids only. */
    async notificationAudience(eventId: EventId): Promise<UserId[]> {
      const event = await repo.getEvent(eventId);
      if (event === null || event.cancelledAt !== null) return [];
      const candidates =
        event.visibility === 'invited'
          ? (await repo.listParticipants(eventId)).map((p) => p.userId)
          : event.visibility === 'subject' && event.subjectId !== null
            ? await directory.listSubjectMemberIds(event.subjectId)
            : await directory.listYearMemberIds(event.academicYearId);
      const audience: UserId[] = [];
      for (const user of candidates) {
        if (user !== event.createdBy && (await canSeeEvent(deps, user, event))) audience.push(user);
      }
      return audience;
    },
  };
}

export type ScheduleService = ReturnType<typeof createScheduleService>;
