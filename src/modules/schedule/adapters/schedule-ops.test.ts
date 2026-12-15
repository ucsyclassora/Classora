import { describe, expect, it, vi } from 'vitest';
import type { AcademicYearId, EventId, SubjectId, UserId } from '@/shared/contracts';
import type { EventRecord, ReminderRecord } from '../ports';
import {
  createJobScheduler,
  createPrivilegedClassroomPort,
  createScheduleDirectory,
  createScheduleRepository,
  toEventRecord,
  toReminderRecord,
  type ScheduleRpc,
} from './schedule-ops';

const U1 = '00000000-0000-4000-8000-000000000001' as UserId;
const U2 = '00000000-0000-4000-8000-000000000002' as UserId;
const Y = '10000000-0000-4000-8000-000000000001' as AcademicYearId;
const S = '40000000-0000-4000-8000-000000000001' as SubjectId;
const E1 = '20000000-0000-4000-8000-000000000001' as EventId;
const R1 = '30000000-0000-4000-8000-000000000001';

const eventRow = (over: Record<string, unknown> = {}) => ({
  id: E1,
  academic_year_id: Y,
  subject_id: null,
  title: 'Trip',
  description: null,
  starts_at: '2026-12-20T09:00:00+00:00',
  ends_at: '2026-12-20T10:30:00.5+00:00',
  all_day: false,
  visibility: 'class',
  cancelled_at: null,
  created_by: U1,
  created_at: '2026-12-01T08:00:00.123456+00:00',
  ...over,
});
const reminderRow = (over: Record<string, unknown> = {}) => ({
  id: R1,
  user_id: U2,
  event_id: E1,
  assignment_id: null,
  remind_at: '2026-12-20T08:00:00+00:00',
  state: 'scheduled',
  dedupe_key: 'k',
  created_at: '2026-12-01T08:00:00+00:00',
  ...over,
});

const fake = (answers: Record<string, unknown>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc: ScheduleRpc = (fn, args) => {
    calls.push({ fn, args });
    if (!(fn in answers)) return Promise.reject(new Error(`unexpected rpc ${fn}`));
    return Promise.resolve(answers[fn]);
  };
  return { rpc, calls };
};

describe('row mapping', () => {
  it('normalises timestamps to UTC ISO strings with milliseconds', () => {
    const e = toEventRecord(eventRow());
    expect(e.startsAt).toBe('2026-12-20T09:00:00.000Z');
    expect(e.endsAt).toBe('2026-12-20T10:30:00.500Z');
    expect(e.createdAt).toBe('2026-12-01T08:00:00.123Z');
    expect(e.cancelledAt).toBeNull();
    expect(e).not.toHaveProperty('academic_year_id');
  });

  it('maps a cancelled event and a reminder', () => {
    expect(toEventRecord(eventRow({ cancelled_at: '2026-12-02T00:00:00+00:00' })).cancelledAt).toBe(
      '2026-12-02T00:00:00.000Z',
    );
    const r = toReminderRecord(reminderRow());
    expect(r).toMatchObject({
      id: R1,
      userId: U2,
      eventId: E1,
      assignmentId: null,
      state: 'scheduled',
      dedupeKey: 'k',
    });
    expect(r.remindAt).toBe('2026-12-20T08:00:00.000Z');
  });

  it('rejects a row of the wrong shape instead of passing it on', () => {
    expect(() => toEventRecord({ ...eventRow(), visibility: 'everyone' })).toThrow();
    expect(() => toReminderRecord({ ...reminderRow(), state: 'weird' })).toThrow();
  });
});

describe('repository', () => {
  it('insertEvent sends the creator as the actor and every column', async () => {
    const { rpc, calls } = fake({ schedule_insert_event: {} });
    const record: EventRecord = {
      ...toEventRecord(eventRow()),
      subjectId: S,
      visibility: 'subject',
    };
    await createScheduleRepository(rpc).insertEvent(record);
    expect(calls).toEqual([
      {
        fn: 'schedule_insert_event',
        args: {
          p_actor: U1,
          p_id: E1,
          p_year: Y,
          p_subject: S,
          p_title: 'Trip',
          p_description: null,
          p_starts: '2026-12-20T09:00:00.000Z',
          p_ends: '2026-12-20T10:30:00.500Z',
          p_all_day: false,
          p_visibility: 'subject',
        },
      },
    ]);
  });

  it('updateEvent sends no actor (the service authorises) and keeps cancelled_at', async () => {
    const { rpc, calls } = fake({ schedule_update_event: {} });
    await createScheduleRepository(rpc).updateEvent({
      ...toEventRecord(eventRow()),
      cancelledAt: '2026-12-02T00:00:00.000Z',
    });
    expect(calls[0]?.args).not.toHaveProperty('p_actor');
    expect(calls[0]?.args['p_cancelled_at']).toBe('2026-12-02T00:00:00.000Z');
  });

  it('getEvent / getReminder answer null for an unknown id', async () => {
    const { rpc } = fake({ schedule_get_event: null, schedule_get_reminder: null });
    const repo = createScheduleRepository(rpc);
    expect(await repo.getEvent(E1)).toBeNull();
    expect(await repo.getReminder(R1)).toBeNull();
  });

  it('listEvents passes the half-open range and maps every row', async () => {
    const { rpc, calls } = fake({
      schedule_list_events: [eventRow(), eventRow({ id: '20000000-0000-4000-8000-000000000002' })],
    });
    const rows = await createScheduleRepository(rpc).listEvents(
      Y,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    expect(rows).toHaveLength(2);
    expect(calls[0]?.args).toEqual({
      p_year: Y,
      p_from: '2026-12-01T00:00:00.000Z',
      p_to: '2027-01-01T00:00:00.000Z',
    });
  });

  it('listParticipants maps rsvp and invitation rows', async () => {
    const { rpc } = fake({
      schedule_list_participants: [
        { event_id: E1, user_id: U2, rsvp: 'yes', added_by: U1 },
        { event_id: E1, user_id: U1, rsvp: null, added_by: U1 },
      ],
    });
    expect(await createScheduleRepository(rpc).listParticipants(E1)).toEqual([
      { eventId: E1, userId: U2, rsvp: 'yes', addedBy: U1 },
      { eventId: E1, userId: U1, rsvp: null, addedBy: U1 },
    ]);
  });

  it('replaceParticipants and upsertRsvp use the atomic ops functions', async () => {
    const { rpc, calls } = fake({ schedule_replace_participants: null, schedule_set_rsvp: null });
    const repo = createScheduleRepository(rpc);
    await repo.replaceParticipants(E1, [U1, U2], U1);
    await repo.upsertRsvp(E1, U2, 'maybe');
    expect(calls).toEqual([
      {
        fn: 'schedule_replace_participants',
        args: { p_actor: U1, p_event: E1, p_users: [U1, U2] },
      },
      { fn: 'schedule_set_rsvp', args: { p_event: E1, p_user: U2, p_rsvp: 'maybe' } },
    ]);
  });

  it('insertReminderIfAbsent reports created / not created and returns the stored record', async () => {
    const candidate: ReminderRecord = toReminderRecord(reminderRow());
    const created = fake({ schedule_insert_reminder: { created: true, reminder: reminderRow() } });
    expect(
      (await createScheduleRepository(created.rpc).insertReminderIfAbsent(candidate)).created,
    ).toBe(true);
    expect(created.calls[0]?.args).toMatchObject({
      p_user: U2,
      p_event: E1,
      p_assignment: null,
      p_dedupe_key: 'k',
    });

    const existing = fake({
      schedule_insert_reminder: {
        created: false,
        reminder: reminderRow({ id: '30000000-0000-4000-8000-0000000000ff' }),
      },
    });
    const out = await createScheduleRepository(existing.rpc).insertReminderIfAbsent(candidate);
    expect(out.created).toBe(false);
    expect(out.record.id).toBe('30000000-0000-4000-8000-0000000000ff');
  });

  it('transitionReminder is a compare-and-set that returns the boolean', async () => {
    const yes = fake({ schedule_transition_reminder: true });
    const no = fake({ schedule_transition_reminder: false });
    expect(
      await createScheduleRepository(yes.rpc).transitionReminder(R1, 'scheduled', 'sent'),
    ).toBe(true);
    expect(await createScheduleRepository(no.rpc).transitionReminder(R1, 'scheduled', 'sent')).toBe(
      false,
    );
    expect(yes.calls[0]?.args).toEqual({ p_id: R1, p_from: 'scheduled', p_to: 'sent' });
  });

  it('propagates a failing rpc (never swallows a write error)', async () => {
    const rpc: ScheduleRpc = () =>
      Promise.reject(new Error('schedule: schedule_insert_event failed (55000)'));
    await expect(
      createScheduleRepository(rpc).insertEvent(toEventRecord(eventRow())),
    ).rejects.toThrow(/55000/);
  });
});

describe('directory and privileged classroom port', () => {
  const facts = (over: Record<string, unknown> = {}) => ({
    approved: true,
    currentMember: true,
    wasMember: true,
    enrolled: false,
    membershipWindow: { joinedAt: '2026-06-01T00:00:00+00:00', endedAt: null },
    enrollmentWindow: null,
    ...over,
  });

  it('exposes membership and enrolment windows (ended / open / none)', async () => {
    const { rpc } = fake({
      schedule_facts: facts({
        membershipWindow: {
          joinedAt: '2026-06-01T00:00:00+00:00',
          endedAt: '2026-09-01T12:00:00+00:00',
        },
      }),
    });
    const dir = createScheduleDirectory(rpc);
    expect(await dir.getMembershipWindow(U2, Y)).toEqual({
      joinedAt: '2026-06-01T00:00:00.000Z',
      endedAt: '2026-09-01T12:00:00.000Z',
    });
    expect(await dir.getEnrollmentWindow(U2, S)).toBeNull();
    expect(await dir.isApproved(U2)).toBe(true);
  });

  it('asks for the facts of the user it is given (any user, not the caller)', async () => {
    const { rpc, calls } = fake({ schedule_facts: facts() });
    await createScheduleDirectory(rpc).getEnrollmentWindow(U2, S);
    expect(calls[0]?.args).toEqual({ p_user: U2, p_year: null, p_subject: S });
  });

  it('lists member ids and looks a subject up', async () => {
    const { rpc } = fake({
      schedule_year_member_ids: [U1, U2],
      schedule_subject_member_ids: [U2],
      schedule_get_subject: {
        id: S,
        academic_year_id: Y,
        name: 'Math',
        code: null,
        is_active: true,
      },
    });
    const dir = createScheduleDirectory(rpc);
    expect(await dir.listYearMemberIds(Y)).toEqual([U1, U2]);
    expect(await dir.listSubjectMemberIds(S)).toEqual([U2]);
    expect(await dir.getSubject(S)).toEqual({
      id: S,
      academicYearId: Y,
      name: 'Math',
      code: null,
      isActive: true,
    });
  });

  it('classroom port: year facts and writability follow the year status', async () => {
    const year = (status: string) => ({
      id: Y,
      label: '2026-27',
      starts_on: '2026-06-01',
      ends_on: '2027-03-31',
      status,
      archived_at: status === 'archived' ? '2027-04-01T00:00:00+00:00' : null,
    });
    const active = createPrivilegedClassroomPort(
      fake({ schedule_get_year: year('active'), schedule_active_year: year('active') }).rpc,
    );
    expect(await active.isYearWritable(Y)).toBe(true);
    expect((await active.getActiveYear())?.label).toBe('2026-27');
    const archived = createPrivilegedClassroomPort(
      fake({ schedule_get_year: year('archived') }).rpc,
    );
    expect(await archived.isYearWritable(Y)).toBe(false);
    expect((await archived.getYear(Y))?.archivedAt).toBe('2027-04-01T00:00:00.000Z');
    const none = createPrivilegedClassroomPort(
      fake({ schedule_get_year: null, schedule_active_year: null }).rpc,
    );
    expect(await none.isYearWritable(Y)).toBe(false);
    expect(await none.getActiveYear()).toBeNull();
  });

  it('classroom port: membership and enrolment come from facts', async () => {
    const port = createPrivilegedClassroomPort(
      fake({ schedule_facts: facts({ currentMember: false, wasMember: true, enrolled: true }) })
        .rpc,
    );
    expect(await port.isCurrentMember(U2, Y)).toBe(false);
    expect(await port.wasMember(U2, Y)).toBe(true);
    expect(await port.isEnrolled(U2, S)).toBe(true);
  });
});

describe('job scheduler', () => {
  it('enqueues through ops.enqueue_job with a dedupe key', async () => {
    const enqueue = vi.fn(() => Promise.resolve(null));
    await createJobScheduler(enqueue).enqueue({
      jobType: 'schedule.reminder.deliver',
      dedupeKey: 'r:1',
      runAt: '2026-12-20T08:00:00.000Z',
      payload: { reminderId: R1 },
    });
    expect(enqueue).toHaveBeenCalledWith('enqueue_job', {
      p_job_type: 'schedule.reminder.deliver',
      p_dedupe_key: 'r:1',
      p_payload: { reminderId: R1 },
      p_run_at: '2026-12-20T08:00:00.000Z',
    });
  });
});
