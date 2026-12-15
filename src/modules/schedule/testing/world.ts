/** Synthetic classroom with fake ports. Test support only. */
import {
  AcademicYearId,
  AssignmentId,
  SubjectId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type ClassroomPort,
  type UserId,
} from '@/shared/contracts';
import { requireApproved, requirePermission } from '@/platform/authz';
import {
  createRecordingAuditService,
  createRecordingEventBus,
  makeAuthContext,
} from '@/platform/testing';
import type { JobScheduler, MembershipWindow, ReminderNotifier, ScheduleDirectory } from '../ports';
import { createScheduleService } from '../service';
import { createMemoryScheduleRepository } from './memory-schedule-repository';

export const uuid = (n: number): string =>
  `20000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
export const YEAR = AcademicYearId.parse(uuid(1));
export const MATHS = SubjectId.parse(uuid(3));
export const HOMEWORK = AssignmentId.parse(uuid(4));
export const NOW = '2026-12-11T03:00:00.000Z';

export function createScheduleWorld(options: { notifier?: ReminderNotifier } = {}) {
  let clock = Date.parse(NOW);
  let seq = 1000;
  let status: AcademicYear['status'] = 'active';
  const members = new Map<string, MembershipWindow>();
  const enrolled = new Map<string, MembershipWindow>();
  const unapproved = new Set<string>();
  const year = (): AcademicYear => ({
    id: YEAR,
    label: '2026',
    startsOn: '2026-01-01',
    endsOn: '2026-12-31',
    status,
    archivedAt: status === 'archived' ? NOW : null,
  });

  const classroom: ClassroomPort = {
    getActiveYear: () => Promise.resolve(status === 'active' ? year() : null),
    getYear: (id) => Promise.resolve(id === YEAR ? year() : null),
    isCurrentMember: (u) => Promise.resolve(members.get(u)?.endedAt === null),
    wasMember: (u) => Promise.resolve(members.has(u)),
    isYearWritable: () => Promise.resolve(status === 'active'),
    isEnrolled: (u) => Promise.resolve(enrolled.get(u)?.endedAt === null),
  };
  const directory: ScheduleDirectory = {
    isApproved: (u) => Promise.resolve(!unapproved.has(u)),
    getMembershipWindow: (u) => Promise.resolve(members.get(u) ?? null),
    getEnrollmentWindow: (u) => Promise.resolve(enrolled.get(u) ?? null),
    getSubject: (id) =>
      Promise.resolve(
        id === MATHS
          ? { id, academicYearId: YEAR, name: 'Maths', code: null, isActive: true }
          : null,
      ),
    listYearMemberIds: () => Promise.resolve([...members.keys()] as UserId[]),
    listSubjectMemberIds: () => Promise.resolve([...enrolled.keys()] as UserId[]),
  };

  const jobs: { jobType: string; dedupeKey: string; runAt: string; reminderId: string }[] = [];
  const scheduler: JobScheduler = {
    enqueue({ jobType, dedupeKey, runAt, payload }) {
      if (!jobs.some((j) => j.jobType === jobType && j.dedupeKey === dedupeKey)) {
        jobs.push({ jobType, dedupeKey, runAt, reminderId: payload['reminderId'] ?? '' });
      }
      return Promise.resolve();
    },
  };
  const delivered = new Map<string, UserId>();
  const notifier: ReminderNotifier = {
    reminderDue({ reminderId, recipientId }) {
      delivered.set(reminderId, recipientId);
      return Promise.resolve();
    },
  };

  const repo = createMemoryScheduleRepository();
  const audit = createRecordingAuditService();
  const events = createRecordingEventBus();
  const schedule = createScheduleService({
    repo,
    classroom,
    directory,
    authz: {
      requireApproved,
      requirePermission,
      assertYearWritable: () =>
        Promise.resolve(
          status === 'active'
            ? ok(undefined)
            : err(appError('ARCHIVE_READ_ONLY', 'year.read_only')),
        ),
    },
    assignments: {
      describeForUser: (u, id) =>
        Promise.resolve(id === HOMEWORK && enrolled.has(u) ? { academicYearId: YEAR } : null),
    },
    jobs: scheduler,
    notifier: options.notifier ?? notifier,
    audit,
    events,
    now: () => new Date(clock),
    newId: () => uuid((seq += 1)),
  });

  const open = (): MembershipWindow => ({ joinedAt: '2026-01-01T00:00:00.000Z', endedAt: null });
  return {
    schedule,
    repo,
    audit,
    events,
    jobs,
    delivered,
    advanceTo(instant: string) {
      clock = Date.parse(instant);
    },
    archive() {
      status = 'archived';
    },
    suspend(user: UserId) {
      unapproved.add(user);
    },
    member(
      overrides: Parameters<typeof makeAuthContext>[0] = {},
      options: { enrolled?: boolean; inYear?: boolean } = {},
    ): AuthContext {
      const ctx = makeAuthContext(overrides);
      if (options.inYear !== false) members.set(ctx.userId, open());
      if (options.enrolled !== false) enrolled.set(ctx.userId, open());
      return ctx;
    },
    manager() {
      return this.member({ role: 'admin', permissions: ['events.manage'] });
    },
  };
}
