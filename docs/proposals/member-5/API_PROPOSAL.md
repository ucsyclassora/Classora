# API proposals (catalog fields that were missing)

Endpoints follow the Account-1 catalog; no unlisted endpoint was added. Gaps resolved with module-local
shapes (in each module's `schemas.ts`) that Member 1 may promote to `src/shared/contracts`:

1. **Create/update event body** (S-2): `{ subjectId?, title(1..200), description?(<=4000), startsAt, endsAt,
allDay, visibility, participantIds? }`, strict. `participantIds` is required when visibility is `invited`
   (creator is always added) and forbidden otherwise. `subjectId` is required when visibility is `subject`.
   All-day events are classroom-midnight to next midnight (exclusive end). PATCH is the same fields, all
   optional, at least one required.
2. **RSVP body** (S-3): `{ rsvp: 'yes' | 'no' | 'maybe' }` -> `{ rsvp }`.
3. **Reminder response** (S-4): `{ id, eventId|null, assignmentId|null, remindAt, state }`. POST returns 201 when
   created and 200 when the same (target, remindAt) already existed. `remindAt` must be in the future.
4. **Notification list** (T-1): `data: { items }`, `meta.nextCursor`; **unread-count**: `{ count }`;
   **read** (T-2): body `{ ids: [1..100] } | { all: true }` -> `{ updated }`.
5. **Preferences** (T-3): `{ items: [{ category, channel, enabled }] }`; any channel other than `in_app` is rejected.
6. **Announcement** (T-4): `{ title <=120, body <=1000 }` -> 201 `{ announcementId, recipients }`; optional
   `Idempotency-Key`. Limits are also checked in bytes (payload < 2048 B), so Burmese text hits it first (~680 chars).
7. **Conversation list item** has no "can send" flag. The UI learns the year is read-only only when a write
   returns ARCHIVE_READ_ONLY. Proposal: add `canSend: boolean` to `Conversation`.
8. List endpoints return `{ items }`; the screens also accept a bare array defensively.
9. **Private chat is blocked** (FORBIDDEN) when the other person is not approved or no longer a member.
