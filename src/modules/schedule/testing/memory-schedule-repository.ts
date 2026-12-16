/** Deterministic in-memory `ScheduleRepository` for tests. NOT persistence. */
import type { EventRecord, ParticipantRecord, ReminderRecord, ScheduleRepository } from '../ports';

export function createMemoryScheduleRepository() {
  const events = new Map<string, EventRecord>();
  const participants = new Map<string, ParticipantRecord>();
  const reminders = new Map<string, ReminderRecord>();
  const ofEvent = (id: string) => [...participants.values()].filter((p) => p.eventId === id);

  const repo: ScheduleRepository = {
    insertEvent(e) {
      events.set(e.id, { ...e });
      return Promise.resolve();
    },
    getEvent(id) {
      const e = events.get(id);
      return Promise.resolve(e === undefined ? null : { ...e });
    },
    updateEvent(e) {
      events.set(e.id, { ...e });
      return Promise.resolve();
    },
    listEvents: (year, from, to) =>
      Promise.resolve(
        [...events.values()].filter(
          (e) =>
            e.academicYearId === year && e.startsAt < to && (e.endsAt > from || e.startsAt >= from),
        ),
      ),
    listParticipants: (id) => Promise.resolve(ofEvent(id)),
    replaceParticipants(eventId, users, addedBy) {
      const previous = new Map(ofEvent(eventId).map((p) => [p.userId, p]));
      for (const user of previous.keys()) participants.delete(`${eventId}:${user}`);
      for (const userId of users) {
        participants.set(`${eventId}:${userId}`, {
          eventId,
          userId,
          addedBy,
          rsvp: previous.get(userId)?.rsvp ?? null,
        });
      }
      return Promise.resolve();
    },
    upsertRsvp(eventId, userId, rsvp) {
      const key = `${eventId}:${userId}`;
      participants.set(key, {
        eventId,
        userId,
        addedBy: participants.get(key)?.addedBy ?? userId,
        rsvp,
      });
      return Promise.resolve();
    },
    insertReminderIfAbsent(candidate) {
      const existing = [...reminders.values()].find(
        (r) => r.userId === candidate.userId && r.dedupeKey === candidate.dedupeKey,
      );
      if (existing !== undefined) {
        return Promise.resolve({ record: { ...existing }, created: false });
      }
      reminders.set(candidate.id, { ...candidate });
      return Promise.resolve({ record: { ...candidate }, created: true });
    },
    getReminder(id) {
      const r = reminders.get(id);
      return Promise.resolve(r === undefined ? null : { ...r });
    },
    listRemindersForUser: (user) =>
      Promise.resolve([...reminders.values()].filter((r) => r.userId === user)),
    listRemindersForEvent: (id) =>
      Promise.resolve([...reminders.values()].filter((r) => r.eventId === id)),
    transitionReminder(id, from, to) {
      const r = reminders.get(id);
      if (r === undefined || r.state !== from) return Promise.resolve(false);
      r.state = to;
      return Promise.resolve(true);
    },
  };
  return repo;
}
