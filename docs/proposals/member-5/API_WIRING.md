# API wiring for Member 1 (route files are outside Member 5's folders)

`src/app/api/v1/**` is not a Member 5 route folder, so no route files were created. The handlers are
finished and return standard `Response` objects through `withApi`; each route file below is a thin shell.

## Composition (one file, e.g. `src/server/member5.ts`, owned by Member 1)

```ts
import 'server-only';
import { getAuthorizationService } from '@/platform/authz/server';
import { createChatHandlers, createChatService } from '@/modules/communication';
import { createScheduleHandlers, createScheduleService } from '@/modules/schedule';
import { createNotificationHandlers, createNotificationService } from '@/modules/notifications';
// Build per request: authz uses the caller's cookies. Repositories/ports are the Supabase adapters
// (not written yet, see SCHEMA_PROPOSAL.md) plus the existing ClassroomPort/FilesPort/AuditService.
export const chatHandlers = createChatHandlers(async () => ({
  authz: await getAuthorizationService(),
  chat: createChatService({/* deps */}),
}));
```

Services are cheap to create, but the in-memory rate limiter and event bus must be **process singletons**
(the same instances every request), otherwise limits and subscriptions reset per request.

## Route files (all under `src/app/api/v1`, each `export const runtime = 'nodejs'`)

| File                                   | Exports                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `conversations/route.ts`               | `GET = chat.listConversations`                                                    |
| `conversations/private/route.ts`       | `POST = chat.openPrivateConversation`                                             |
| `conversations/[id]/messages/route.ts` | `GET`, `POST` = `listMessages`, `sendMessage` (pass `{ id }` from `await params`) |
| `conversations/[id]/read/route.ts`     | `POST = chat.markRead`                                                            |
| `messages/[id]/route.ts`               | `PATCH = editMessage`, `DELETE = deleteMessage`                                   |
| `messages/[id]/moderate/route.ts`      | `DELETE = moderateMessage`                                                        |
| `events/route.ts`                      | `GET = listEvents`, `POST = createEvent`                                          |
| `events/[id]/route.ts`                 | `GET = getEvent`, `PATCH = updateEvent`                                           |
| `events/[id]/cancel/route.ts`          | `POST = cancelEvent`                                                              |
| `events/[id]/rsvp/route.ts`            | `PUT = setRsvp`                                                                   |
| `reminders/route.ts`                   | `GET = listReminders`, `POST = createReminder`                                    |
| `reminders/[id]/route.ts`              | `DELETE = deleteReminder`                                                         |
| `notifications/route.ts`               | `GET = list`                                                                      |
| `notifications/unread-count/route.ts`  | `GET = unreadCount`                                                               |
| `notifications/read/route.ts`          | `POST = markRead`                                                                 |
| `notification-preferences/route.ts`    | `GET = getPreferences`, `PUT = putPreferences`                                    |
| `announcements/route.ts`               | `POST = announce`                                                                 |

Example:

```ts
// src/app/api/v1/messages/[id]/route.ts
import { chatHandlers } from '@/server/member5';
type Ctx = { params: Promise<{ id: string }> };
export const PATCH = async (req: Request, ctx: Ctx) =>
  (await chatHandlers()).editMessage(req, await ctx.params);
export const DELETE = async (req: Request, ctx: Ctx) =>
  (await chatHandlers()).deleteMessage(req, await ctx.params);
```

## Event bus and jobs

```ts
registerNotificationHandlers(bus, notifications, { conversations: createConversationAudience(chatRepo), calendar: schedule, learning: /* Member 3 */ });
registerScheduleHandlers(bus, schedule);               // year.archived cancels pending reminders
jobRegistry.register(REMINDER_JOB_TYPE, createReminderJobHandler(schedule));
// ReminderNotifier for the schedule service = the notification service itself (it has reminderDue()).
```

`JobScheduler.enqueue` maps to `ops.enqueue_job(p_job_type, p_dedupe_key, p_payload, p_run_at)` (migration 007).
