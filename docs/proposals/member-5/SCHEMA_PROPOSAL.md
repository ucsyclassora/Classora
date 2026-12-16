# Schema proposal (nothing here was executed or added to migrations)

Migrations 001-008 contain **none** of the tables below (checked: they create profiles, audit_events,
background_jobs, idempotency_keys, academic_years, memberships, subjects, subject_enrollments and a few
system tables). Names and columns follow the Account-1 `DATABASE_SCHEMA.md`; each repository interface in
`ports.ts` documents what it needs. Member 1 owns the final shape.

| Table                      | Used by                                                 | Notes from the implementation                                                                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversations`            | `ChatRepository`                                        | type class/subject/private, academic_year_id, subject_id, user_low/user_high (private only), partial unique indexes. `findOrCreateConversation` must be atomic.                                                                                                                    |
| `conversation_user_state`  | `getReadState`, `advanceReadState`                      | `advanceReadState` must be monotonic (never move backwards), done in one statement.                                                                                                                                                                                                |
| `messages`                 | `ChatRepository`                                        | `client_message_id` unique per (conversation_id, sender_id). **Added need:** `payload_fingerprint text` (hash of body+attachments) so a reused client id with different content returns IDEMPOTENCY_KEY_REUSED. Soft delete: body becomes `[deleted]`, `deleted_at`, `deleted_by`. |
| `message_attachments`      | `findMessagesByAttachment`                              | needed by `FileReferenceResolver('message_attachment')`; index on file_id.                                                                                                                                                                                                         |
| `events`                   | `ScheduleRepository`                                    | `starts_at`, `ends_at` timestamptz; `all_day` stored as classroom-midnight to next midnight (exclusive end); `created_by`, `created_at` are read by the visibility rule (D-028).                                                                                                   |
| `event_participants`       | `listParticipants`, `replaceParticipants`, `upsertRsvp` | `replaceParticipants` must be atomic and keep rsvp of retained users.                                                                                                                                                                                                              |
| `reminders`                | `insertReminderIfAbsent`, `transitionReminder`          | `unique(user_id, dedupe_key)`; `transitionReminder` is a compare-and-set UPDATE ... WHERE state = :from.                                                                                                                                                                           |
| `notifications`            | `NotificationRepository`                                | `unique(recipient_id, dedupe_key)`; payload CHECK < 2048 bytes; keyset index (recipient_id, created_at desc, id desc).                                                                                                                                                             |
| `notification_preferences` | `getPreferences`, `upsertPreferences`                   | unique(user_id, category, channel); v1 stores only channel `in_app`.                                                                                                                                                                                                               |

## Things the schema should add or decide

1. **Message ordering.** Keyset order is `(created_at, id)`. Two concurrent inserts can commit out of
   order, so a client that fetched "latest" can miss a row. Proposal: a per-conversation monotonically
   increasing `seq` (assigned in the insert function) and use it as the cursor.
2. **Edit/delete signals.** Realtime currently signals only `message.created`. Edits and deletes appear after
   the next 15 s poll or reload. Proposal: add `message.updated` to `RealtimeMessageSignal`.
3. **Retention of deleted messages.** v1 keeps no revision for sender deletes (D-017 says revisions are
   server-only). Confirm whether the original body must be kept for moderation.
4. **Membership windows** (D-028) can be answered from existing tables: `academic_year_memberships`
   (`joined_at`, `ended_at`) and `subject_enrollments` (`created_at`, `ended_at`). The `ConversationDirectory`
   and `ScheduleDirectory` adapters are therefore implementable now (owner: Member 2 or Member 1); only
   `isApproved` and profile summaries come from `profiles`.
5. **Year provisioning.** `provisionYearConversations(year)` creates the class and per-subject conversations.
   It needs a trigger: events `year.activated` and `subject.created` are not in `DomainEvent`.
6. **RLS** as in `RLS_POLICY_DESIGN.md`: messages visible via `can_access_conversation`, events by visibility,
   notifications/reminders owner-only. The services already enforce the same rules; RLS remains the second layer.
