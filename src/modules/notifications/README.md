# notifications (Member 5)

In-app notifications, preferences and class announcements. Finished and unit-tested against in-memory fakes;
**no database adapter** (notifications and notification_preferences are not in migrations 001-008).

- `service.ts` `notify` (internal, per-type payload allow-list, dedupe, preferences, approved recipients only),
  list/unread/mark-read, preferences, announcements (idempotent, audited, rate-limited).
- `integration.ts` event-bus subscribers (private message, event created, assignment published, grade released,
  account approved). Content such as message text or grades is never copied.
- `http.ts` handlers for T-1 to T-4. `ui/NotificationsScreen.tsx` list, mark read, settings, announcement form.

Public API: `src/modules/notifications/index.ts`.
