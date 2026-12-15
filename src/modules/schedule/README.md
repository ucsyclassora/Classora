# schedule (Member 5)

Calendar events, RSVP and reminders (no recurrence, in-app only, classroom time Asia/Yangon). Finished and
unit-tested against in-memory fakes; **no database adapter** (events, event_participants and reminders are not in
migrations 001-008).

- `service.ts` events (create/update/cancel/list/get), RSVP, reminders, reminder delivery, audience for `event.created`.
- `visibility.ts` the one read rule (class/subject/invited, archived windows).
- `time.ts` pure zone helpers and month grid. `http.ts` handlers for S-1 to S-4.
- `integration.ts` job handler for `schedule.reminder.deliver` and the `year.archived` subscriber.
- `ui/CalendarScreen.tsx` month grid, agenda, RSVP, reminders, manager create/edit/cancel.

Public API: `src/modules/schedule/index.ts`.
