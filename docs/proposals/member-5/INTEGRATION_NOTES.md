# Integration notes

## Navigation (Member 1 to wire)

| Label key (en / my text in `communication/catalog.ts`) | Route            | Visible to       |
| ------------------------------------------------------ | ---------------- | ---------------- |
| `nav.chat` Chat / စကားပြော                             | `/chat`          | approved members |
| `nav.calendar` Calendar / ပြက္ခဒိန်                       | `/calendar`      | approved members |
| `nav.notifications` Notifications / အကြောင်းကြားချက်များ | `/notifications` | approved members |

Deep links produced by notifications: `/chat?c=<conversationId>`, `/calendar?e=<eventId>`,
`/assignments/<assignmentId>` (Member 3 route; confirm the path).
Unread badge: `GET /api/v1/notifications/unread-count`.

## What each module exposes (only through its `index.ts`)

- communication: `createChatService`, `createChatHandlers`, `createMessageAttachmentResolver` (register with Files:
  lets `files` authorize downloads through a message without importing chat), `createConversationAudience`,
  `createConversationSubscriber` (Realtime), `ChatScreen`, `SectionShell`.
- schedule: `createScheduleService`, `createScheduleHandlers`, `createReminderJobHandler`, `registerScheduleHandlers`.
- notifications: `createNotificationService` (also satisfies `ReminderNotifier`), `createNotificationHandlers`,
  `registerNotificationHandlers`.

## Ports each module needs (see `ports.ts`)

Chat: `ChatRepository`, `ConversationDirectory`, `ClassroomPort`, `FilesPort`, `AuthorizationService`, `AuditService`,
`EventBus`, `RateLimiter`. Schedule: `ScheduleRepository`, `ScheduleDirectory`, `AssignmentReadPort`, `JobScheduler`,
`ReminderNotifier`. Notifications: `NotificationRepository`, `NotificationDirectory`, `NotificationSources`,
`IdempotencyStore` (existing `createSupabaseIdempotencyStore`).

## Behaviour decisions you may want to change

- Class and subject chat create **no** per-member notification (unread counts only); private messages do.
- `message.new` notifications carry only `conversationId` and `conversationType` (D-024).
- The notification list polls every 30 s; the `user:<id>` Realtime channel is not used yet.
- Chat uses Realtime signals when a subscriber is passed to `ChatScreen`, and always polls every 15 s as a fallback.
  `ChatScreen` is not given a subscriber by `src/app/chat/page.tsx`; wiring needs the browser Supabase client:
  `createConversationSubscriber(client as unknown as RealtimeClientLike)` (cast because real client types could not
  be compared here).
- Attachments: messages **display** attachments (download link `/api/v1/files/{id}/download`) but the composer has no
  file picker; it needs Member 4's upload component.
- Reminders do not follow an event that is later rescheduled (they stay at the original time).
- Event read access follows the visibility rules only; a manager who is not enrolled in a subject cannot see that
  subject's events (matches the RLS design, flagged in case it is not intended).
