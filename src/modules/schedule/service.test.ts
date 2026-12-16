import { describe, expect, it } from 'vitest';
import type { EventId, Result } from '@/shared/contracts';
import { createReminderJobHandler, registerScheduleHandlers } from './integration';
import { CreateEventRequest } from './schemas';
import { createScheduleWorld, HOMEWORK, MATHS, uuid, YEAR } from './testing/world';

const code = (r: Result<unknown>): string => (r.ok ? 'OK' : r.error.code);
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.error.code}`);
  return r.value;
};
const input = (extra: Record<string, unknown> = {}) =>
  CreateEventRequest.parse({
    title: 'Science fair',
    startsAt: '2026-12-15T02:30:00.000Z',
    endsAt: '2026-12-15T04:00:00.000Z',
    visibility: 'class',
    ...extra,
  });
const range = { from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' };

describe('event permissions and visibility', () => {
  it('requires events.manage to create, update and cancel', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const member = w.member();
    const event = value(await w.schedule.createEvent(manager, input()));
    expect(code(await w.schedule.createEvent(member, input()))).toBe('FORBIDDEN');
    expect(code(await w.schedule.updateEvent(member, event.id, { title: 'x' }))).toBe('FORBIDDEN');
    expect(code(await w.schedule.cancelEvent(member, event.id))).toBe('FORBIDDEN');
  });

  it('applies class, subject and invited visibility with no role bypass', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const enrolled = w.member();
    const notEnrolled = w.member({}, { enrolled: false });
    const owner = w.member({ role: 'owner' }, { enrolled: false });
    const klass = value(await w.schedule.createEvent(manager, input()));
    const subject = value(
      await w.schedule.createEvent(manager, input({ visibility: 'subject', subjectId: MATHS })),
    );
    const invited = value(
      await w.schedule.createEvent(
        manager,
        input({ visibility: 'invited', participantIds: [enrolled.userId] }),
      ),
    );
    const seen = async (who: typeof manager) =>
      value(await w.schedule.listEvents(who, range)).map((e) => e.id);
    expect(await seen(enrolled)).toEqual([klass.id, subject.id, invited.id]);
    expect(await seen(notEnrolled)).toEqual([klass.id]);
    expect(await seen(owner)).toEqual([klass.id]);
    expect(await seen(manager)).toEqual([klass.id, subject.id, invited.id]);
    expect(code(await w.schedule.getEvent(owner, invited.id))).toBe('NOT_FOUND');
    expect(code(await w.schedule.updateEvent(owner, invited.id, { title: 'x' }))).toBe('NOT_FOUND');
  });

  it('does not let an earlier RSVP grant access after an event becomes invite-only', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const curious = w.member();
    const friend = w.member();
    const event = value(await w.schedule.createEvent(manager, input()));
    value(await w.schedule.setRsvp(curious, event.id, 'yes'));
    value(
      await w.schedule.updateEvent(manager, event.id, {
        visibility: 'invited',
        participantIds: [friend.userId],
      }),
    );
    expect(code(await w.schedule.getEvent(curious, event.id))).toBe('NOT_FOUND');
    expect(code(await w.schedule.getEvent(friend, event.id))).toBe('OK');
  });

  it('validates times, subject and participants', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const outsider = w.member({}, { inYear: false });
    const bad = [
      input({ endsAt: '2026-12-15T02:00:00.000Z' }),
      input({ visibility: 'subject' }),
      input({ visibility: 'subject', subjectId: uuid(77) }),
      input({ visibility: 'invited' }),
      input({ visibility: 'invited', participantIds: [outsider.userId] }),
      input({ allDay: true }),
    ];
    for (const request of bad) {
      expect(code(await w.schedule.createEvent(manager, request))).toBe('VALIDATION_FAILED');
    }
    // 15 Dec in Asia/Yangon runs 14 Dec 17:30Z to 15 Dec 17:30Z.
    const allDay = input({
      allDay: true,
      startsAt: '2026-12-14T17:30:00.000Z',
      endsAt: '2026-12-15T17:30:00.000Z',
    });
    expect(code(await w.schedule.createEvent(manager, allDay))).toBe('OK');
  });

  it('limits the list range', async () => {
    const w = createScheduleWorld();
    const wide = { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' };
    expect(code(await w.schedule.listEvents(w.member(), wide))).toBe('VALIDATION_FAILED');
  });
});

describe('cancel and archive', () => {
  it('cancels once with one audit row and stops its reminders', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const member = w.member();
    const event = value(await w.schedule.createEvent(manager, input()));
    value(
      await w.schedule.createReminder(member, {
        eventId: event.id,
        remindAt: '2026-12-15T01:30:00.000Z',
      }),
    );
    value(await w.schedule.cancelEvent(manager, event.id));
    value(await w.schedule.cancelEvent(manager, event.id));
    expect(w.audit.events.map((a) => a.event.action)).toEqual(['event.cancelled']);
    expect(value(await w.schedule.listReminders(member))).toEqual([]);
    expect(code(await w.schedule.setRsvp(member, event.id, 'yes'))).toBe('CONFLICT');
    expect(code(await w.schedule.updateEvent(manager, event.id, { title: 'x' }))).toBe('CONFLICT');
  });

  it('is read-only in an archived year and cancels pending reminders', async () => {
    const w = createScheduleWorld();
    const manager = w.manager();
    const member = w.member();
    const event = value(await w.schedule.createEvent(manager, input()));
    const reminder = value(
      await w.schedule.createReminder(member, {
        eventId: event.id,
        remindAt: '2026-12-15T01:30:00.000Z',
      }),
    ).reminder;
    registerScheduleHandlers(w.events, w.schedule);
    w.archive();
    await w.events.publish({ type: 'year.archived', academicYearId: YEAR });
    expect((await w.repo.getReminder(reminder.id))?.state).toBe('cancelled');
    expect(code(await w.schedule.getEvent(member, event.id))).toBe('OK');
    expect(code(await w.schedule.updateEvent(manager, event.id, { title: 'x' }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(code(await w.schedule.setRsvp(member, event.id, 'yes'))).toBe('ARCHIVE_READ_ONLY');
    expect(
      code(
        await w.schedule.createReminder(member, {
          eventId: event.id,
          remindAt: '2026-12-15T01:00:00.000Z',
        }),
      ),
    ).toBe('ARCHIVE_READ_ONLY');
  });
});

describe('reminders', () => {
  const REMIND = '2026-12-15T01:30:00.000Z';
  async function setup() {
    const w = createScheduleWorld();
    const manager = w.manager();
    const member = w.member();
    const event = value(await w.schedule.createEvent(manager, input()));
    const create = (eventId: EventId = event.id) =>
      w.schedule.createReminder(member, { eventId, remindAt: REMIND });
    return { w, manager, member, event, create };
  }

  it('is idempotent on create and enqueues one job', async () => {
    const { w, create } = await setup();
    const results = await Promise.all([create(), create(), create()]);
    expect(new Set(results.map((r) => value(r).reminder.id)).size).toBe(1);
    expect(w.jobs).toHaveLength(1);
  });

  it('rejects past times and events the caller cannot see', async () => {
    const { w, manager, member, event } = await setup();
    expect(
      code(
        await w.schedule.createReminder(member, {
          eventId: event.id,
          remindAt: '2026-12-01T00:00:00.000Z',
        }),
      ),
    ).toBe('VALIDATION_FAILED');
    const hidden = value(
      await w.schedule.createEvent(
        manager,
        input({ visibility: 'invited', participantIds: [manager.userId] }),
      ),
    );
    expect(
      code(await w.schedule.createReminder(member, { eventId: hidden.id, remindAt: REMIND })),
    ).toBe('NOT_FOUND');
  });

  it("hides other people's reminders", async () => {
    const { w, create } = await setup();
    const { reminder } = value(await create());
    const owner = w.member({ role: 'owner' });
    expect(value(await w.schedule.listReminders(owner))).toEqual([]);
    expect(code(await w.schedule.cancelReminder(owner, reminder.id))).toBe('NOT_FOUND');
  });

  it('delivers once even when the job runs repeatedly and in parallel', async () => {
    const { w, create } = await setup();
    const { reminder } = value(await create());
    const run = createReminderJobHandler(w.schedule);
    const job = {
      id: 'j',
      job_type: 't',
      dedupe_key: 'd',
      attempts: 1,
      payload: { reminderId: reminder.id },
    };
    w.advanceTo(REMIND);
    await Promise.all([run(job), run(job)]);
    await run(job);
    expect(w.delivered.size).toBe(1);
    expect((await w.repo.getReminder(reminder.id))?.state).toBe('sent');
  });

  it('refuses to fire early so the job is retried', async () => {
    const { w, create } = await setup();
    const { reminder } = value(await create());
    let failed = false;
    await w.schedule.deliverReminder(reminder.id).catch(() => (failed = true));
    expect(failed).toBe(true);
    expect(w.delivered.size).toBe(0);
  });

  it('re-checks eligibility at delivery time', async () => {
    const { w, member, create } = await setup();
    const { reminder } = value(await create());
    w.suspend(member.userId);
    w.advanceTo(REMIND);
    expect(await w.schedule.deliverReminder(reminder.id)).toBe('cancelled');
    expect(w.delivered.size).toBe(0);
  });

  it('does not deliver for an event that has already ended', async () => {
    const { w, create } = await setup();
    const { reminder } = value(await create());
    w.advanceTo('2026-12-16T00:00:00.000Z');
    expect(await w.schedule.deliverReminder(reminder.id)).toBe('cancelled');
  });

  it('can be re-created after being removed', async () => {
    const { w, member, create } = await setup();
    const first = value(await create()).reminder;
    value(await w.schedule.cancelReminder(member, first.id));
    const again = value(await create());
    expect(again).toMatchObject({ created: true, reminder: { id: first.id, state: 'scheduled' } });
  });

  it('supports assignment reminders through the learning port', async () => {
    const { w, member } = await setup();
    const outsider = w.member({}, { enrolled: false });
    const request = { assignmentId: HOMEWORK, remindAt: REMIND };
    expect(code(await w.schedule.createReminder(member, request))).toBe('OK');
    expect(code(await w.schedule.createReminder(outsider, request))).toBe('NOT_FOUND');
  });
});
