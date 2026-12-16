/**
 * Module-owned interfaces. No Supabase adapter: events, event_participants and reminders are not in
 * migrations 001-008. Field names follow the Account-1 DATABASE_SCHEMA design.
 */
import type {
  AcademicYearId,
  AssignmentId,
  CalendarEvent,
  EventId,
  Subject,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import type { Reminder, RsvpValue } from './schemas';

export interface EventRecord extends CalendarEvent {
  createdBy: UserId;
  createdAt: string;
}

export interface ParticipantRecord {
  eventId: EventId;
  userId: UserId;
  rsvp: RsvpValue | null;
  addedBy: UserId;
}

export interface ReminderRecord extends Reminder {
  userId: UserId;
  dedupeKey: string;
  createdAt: string;
}

export interface ScheduleRepository {
  insertEvent(event: EventRecord): Promise<void>;
  getEvent(id: EventId): Promise<EventRecord | null>;
  updateEvent(event: EventRecord): Promise<void>;
  /** Events of the year overlapping [from, to). */
  listEvents(year: AcademicYearId, from: string, to: string): Promise<EventRecord[]>;

  listParticipants(event: EventId): Promise<ParticipantRecord[]>;
  /** ATOMIC: the participant set becomes exactly `users`; kept users keep their RSVP. */
  replaceParticipants(event: EventId, users: readonly UserId[], addedBy: UserId): Promise<void>;
  upsertRsvp(event: EventId, user: UserId, rsvp: RsvpValue): Promise<void>;

  /** ATOMIC on (userId, dedupeKey). */
  insertReminderIfAbsent(
    reminder: ReminderRecord,
  ): Promise<{ record: ReminderRecord; created: boolean }>;
  getReminder(id: string): Promise<ReminderRecord | null>;
  listRemindersForUser(user: UserId): Promise<ReminderRecord[]>;
  listRemindersForEvent(event: EventId): Promise<ReminderRecord[]>;
  /** ATOMIC compare-and-set. False when the current state is not `from`. */
  transitionReminder(
    id: string,
    from: ReminderRecord['state'],
    to: ReminderRecord['state'],
  ): Promise<boolean>;
}

export interface MembershipWindow {
  joinedAt: string;
  endedAt: string | null;
}

/** Beyond `ClassroomPort`; to be provided by Member 2 (see CONTRACT_PROPOSAL.md). */
export interface ScheduleDirectory {
  isApproved(user: UserId): Promise<boolean>;
  getMembershipWindow(user: UserId, year: AcademicYearId): Promise<MembershipWindow | null>;
  getEnrollmentWindow(user: UserId, subject: SubjectId): Promise<MembershipWindow | null>;
  getSubject(id: SubjectId): Promise<Subject | null>;
  listYearMemberIds(year: AcademicYearId): Promise<UserId[]>;
  listSubjectMemberIds(subject: SubjectId): Promise<UserId[]>;
}

/** Provided by learning (Member 3). Null when the user may not read the assignment. */
export interface AssignmentReadPort {
  describeForUser(
    user: UserId,
    assignment: AssignmentId,
  ): Promise<{ academicYearId: AcademicYearId } | null>;
}

/** Adapter over `ops.enqueue_job` (migration 007): a duplicate (jobType, dedupeKey) is a no-op. */
export interface JobScheduler {
  enqueue(job: {
    jobType: string;
    dedupeKey: string;
    runAt: string;
    payload: Record<string, string>;
  }): Promise<void>;
}

/**
 * Implemented at the composition root with the notifications module; schedule never imports it (IR-5).
 * MUST be idempotent per reminderId.
 */
export interface ReminderNotifier {
  reminderDue(input: {
    recipientId: UserId;
    reminderId: string;
    entityType: 'event' | 'assignment';
    entityId: string;
  }): Promise<void>;
}
