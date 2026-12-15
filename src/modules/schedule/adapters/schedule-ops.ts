/**
 * Privileged half of the schedule module, written against an injected `rpc` so it is unit-testable.
 * `ops-schedule.ts` binds it to the service-role client (IR-6). Every call goes through an `ops.schedule_*` function (0015).
 *
 * Why privileged reads too: `canSeeEvent` is evaluated for users OTHER than the caller (notification audience, reminder
 * delivery), and a user-scoped client can only see its own facts under RLS. The service layer + `private.can_see_event`
 * (mirrored in code) stay the authority on who may see what; the RLS select policies protect direct client access.
 */
import { z } from 'zod';
import {
  AcademicYearId,
  AssignmentId,
  EventId,
  SubjectId,
  UserId,
  type AcademicYear,
  type ClassroomPort,
  type Subject,
} from '@/shared/contracts';
import type {
  EventRecord,
  JobScheduler,
  MembershipWindow,
  ParticipantRecord,
  ReminderRecord,
  ScheduleDirectory,
  ScheduleRepository,
} from '../ports';

export type ScheduleRpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

const iso = (v: string): string => new Date(v).toISOString();
const isoOrNull = (v: string | null): string | null => (v === null ? null : iso(v));

const EventRow = z.object({
  id: z.string(),
  academic_year_id: z.string(),
  subject_id: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  starts_at: z.string(),
  ends_at: z.string(),
  all_day: z.boolean(),
  visibility: z.enum(['class', 'subject', 'invited']),
  cancelled_at: z.string().nullable(),
  created_by: z.string(),
  created_at: z.string(),
});
const ParticipantRow = z.object({
  event_id: z.string(),
  user_id: z.string(),
  rsvp: z.enum(['yes', 'no', 'maybe']).nullable(),
  added_by: z.string(),
});
const ReminderRow = z.object({
  id: z.string(),
  user_id: z.string(),
  event_id: z.string().nullable(),
  assignment_id: z.string().nullable(),
  remind_at: z.string(),
  state: z.enum(['scheduled', 'sent', 'cancelled']),
  dedupe_key: z.string(),
  created_at: z.string(),
});
const YearRow = z.object({
  id: z.string(),
  label: z.string(),
  starts_on: z.string(),
  ends_on: z.string(),
  status: z.enum(['planned', 'active', 'archived']),
  archived_at: z.string().nullable(),
});
const SubjectRow = z.object({
  id: z.string(),
  academic_year_id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  is_active: z.boolean(),
});
const Window = z.object({ joinedAt: z.string(), endedAt: z.string().nullable() }).nullable();
const Facts = z.object({
  approved: z.boolean(),
  currentMember: z.boolean(),
  wasMember: z.boolean(),
  enrolled: z.boolean(),
  membershipWindow: Window,
  enrollmentWindow: Window,
});
const ReminderInsert = z.object({ created: z.boolean(), reminder: ReminderRow });

export const toEventRecord = (data: unknown): EventRecord => {
  const r = EventRow.parse(data);
  return {
    id: EventId.parse(r.id),
    academicYearId: AcademicYearId.parse(r.academic_year_id),
    subjectId: r.subject_id === null ? null : SubjectId.parse(r.subject_id),
    title: r.title,
    description: r.description,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    allDay: r.all_day,
    visibility: r.visibility,
    cancelledAt: isoOrNull(r.cancelled_at),
    createdBy: UserId.parse(r.created_by),
    createdAt: iso(r.created_at),
  };
};

export const toReminderRecord = (data: unknown): ReminderRecord => {
  const r = ReminderRow.parse(data);
  return {
    id: r.id,
    userId: UserId.parse(r.user_id),
    eventId: r.event_id === null ? null : EventId.parse(r.event_id),
    assignmentId: r.assignment_id === null ? null : AssignmentId.parse(r.assignment_id),
    remindAt: iso(r.remind_at),
    state: r.state,
    dedupeKey: r.dedupe_key,
    createdAt: iso(r.created_at),
  };
};

const toWindow = (w: z.infer<typeof Window>): MembershipWindow | null =>
  w === null ? null : { joinedAt: iso(w.joinedAt), endedAt: isoOrNull(w.endedAt) };

const optional = <T>(data: unknown, map: (d: unknown) => T): T | null =>
  data === null || data === undefined ? null : map(data);
const list = <T>(data: unknown, map: (d: unknown) => T): T[] =>
  z.array(z.unknown()).parse(data).map(map);

export function createScheduleRepository(rpc: ScheduleRpc): ScheduleRepository {
  return {
    async insertEvent(e) {
      await rpc('schedule_insert_event', {
        p_actor: e.createdBy,
        p_id: e.id,
        p_year: e.academicYearId,
        p_subject: e.subjectId,
        p_title: e.title,
        p_description: e.description,
        p_starts: e.startsAt,
        p_ends: e.endsAt,
        p_all_day: e.allDay,
        p_visibility: e.visibility,
      });
    },
    async getEvent(id) {
      return optional(await rpc('schedule_get_event', { p_id: id }), toEventRecord);
    },
    async updateEvent(e) {
      await rpc('schedule_update_event', {
        p_id: e.id,
        p_subject: e.subjectId,
        p_title: e.title,
        p_description: e.description,
        p_starts: e.startsAt,
        p_ends: e.endsAt,
        p_all_day: e.allDay,
        p_visibility: e.visibility,
        p_cancelled_at: e.cancelledAt,
      });
    },
    async listEvents(year, from, to) {
      return list(
        await rpc('schedule_list_events', { p_year: year, p_from: from, p_to: to }),
        toEventRecord,
      );
    },
    async listParticipants(event) {
      return list(
        await rpc('schedule_list_participants', { p_event: event }),
        (d): ParticipantRecord => {
          const p = ParticipantRow.parse(d);
          return {
            eventId: EventId.parse(p.event_id),
            userId: UserId.parse(p.user_id),
            rsvp: p.rsvp,
            addedBy: UserId.parse(p.added_by),
          };
        },
      );
    },
    async replaceParticipants(event, users, addedBy) {
      await rpc('schedule_replace_participants', {
        p_actor: addedBy,
        p_event: event,
        p_users: [...users],
      });
    },
    async upsertRsvp(event, user, rsvp) {
      await rpc('schedule_set_rsvp', { p_event: event, p_user: user, p_rsvp: rsvp });
    },
    async insertReminderIfAbsent(r) {
      const out = ReminderInsert.parse(
        await rpc('schedule_insert_reminder', {
          p_id: r.id,
          p_user: r.userId,
          p_event: r.eventId,
          p_assignment: r.assignmentId,
          p_remind_at: r.remindAt,
          p_dedupe_key: r.dedupeKey,
        }),
      );
      return { record: toReminderRecord(out.reminder), created: out.created };
    },
    async getReminder(id) {
      return optional(await rpc('schedule_get_reminder', { p_id: id }), toReminderRecord);
    },
    async listRemindersForUser(user) {
      return list(
        await rpc('schedule_list_reminders_for_user', { p_user: user }),
        toReminderRecord,
      );
    },
    async listRemindersForEvent(event) {
      return list(
        await rpc('schedule_list_reminders_for_event', { p_event: event }),
        toReminderRecord,
      );
    },
    async transitionReminder(id, from, to) {
      return z
        .boolean()
        .parse(await rpc('schedule_transition_reminder', { p_id: id, p_from: from, p_to: to }));
    },
  };
}

const facts = async (rpc: ScheduleRpc, user: string, year: string | null, subject: string | null) =>
  Facts.parse(await rpc('schedule_facts', { p_user: user, p_year: year, p_subject: subject }));

const toSubject = (d: unknown): Subject => {
  const s = SubjectRow.parse(d);
  return {
    id: SubjectId.parse(s.id),
    academicYearId: AcademicYearId.parse(s.academic_year_id),
    name: s.name,
    code: s.code,
    isActive: s.is_active,
  };
};

export function createScheduleDirectory(rpc: ScheduleRpc): ScheduleDirectory {
  return {
    isApproved: async (user) => (await facts(rpc, user, null, null)).approved,
    getMembershipWindow: async (user, year) =>
      toWindow((await facts(rpc, user, year, null)).membershipWindow),
    getEnrollmentWindow: async (user, subject) =>
      toWindow((await facts(rpc, user, null, subject)).enrollmentWindow),
    getSubject: async (id) =>
      optional(await rpc('schedule_get_subject', { p_subject: id }), toSubject),
    listYearMemberIds: async (year) =>
      list(await rpc('schedule_year_member_ids', { p_year: year }), (d) => UserId.parse(d)),
    listSubjectMemberIds: async (subject) =>
      list(await rpc('schedule_subject_member_ids', { p_subject: subject }), (d) =>
        UserId.parse(d),
      ),
  };
}

const toYear = (d: unknown): AcademicYear => {
  const y = YearRow.parse(d);
  return {
    id: AcademicYearId.parse(y.id),
    label: y.label,
    startsOn: y.starts_on,
    endsOn: y.ends_on,
    status: y.status,
    archivedAt: isoOrNull(y.archived_at),
  };
};

/**
 * ClassroomPort facts about ANY user (the stock port runs on the caller's client and fails closed for other users).
 * Only the booleans the schedule service consumes leave this object.
 */
export function createPrivilegedClassroomPort(rpc: ScheduleRpc): ClassroomPort {
  const getYear = async (id: string) =>
    optional(await rpc('schedule_get_year', { p_year: id }), toYear);
  return {
    getActiveYear: async () => optional(await rpc('schedule_active_year', {}), toYear),
    getYear,
    isCurrentMember: async (user, year) => (await facts(rpc, user, year, null)).currentMember,
    wasMember: async (user, year) => (await facts(rpc, user, year, null)).wasMember,
    isYearWritable: async (year) => (await getYear(year))?.status === 'active',
    isEnrolled: async (user, subject) => (await facts(rpc, user, null, subject)).enrolled,
  };
}

/** Over `ops.enqueue_job` (0007): a duplicate (jobType, dedupeKey) is a no-op. */
export function createJobScheduler(rpc: ScheduleRpc): JobScheduler {
  return {
    async enqueue(job) {
      await rpc('enqueue_job', {
        p_job_type: job.jobType,
        p_dedupe_key: job.dedupeKey,
        p_payload: job.payload,
        p_run_at: job.runAt,
      });
    },
  };
}
