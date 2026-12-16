# RC3 progress — communication (chat) backend

Status: **written and verified** (network became available late in the session).

## Added

- `supabase/migrations/20261214000014_chat.sql` — conversations, messages (per-conversation `seq`), read state,
  attachments, server-only revisions/counters, `private.can_access_conversation` (D-028 windows), RLS, `ops.*` write and
  lookup functions, year/subject provisioning triggers (+ backfill), signal-only realtime broadcast + channel policy.
- `supabase/tests/database/012_chat.sql` — pgTAP (provisioning, idempotent send, ordering, edit/delete, read pointer,
  access matrix, forbidden columns, server-only writes). Archived-year window is NOT covered (no archive ops function yet).
- `src/modules/communication/adapters/{chat-shared,ops-chat,supabase-chat-repository,supabase-conversation-directory}.ts`
- `src/modules/communication/server.ts` (composition root), index exports, 6 route files (chat + moderation), ROUTE_TABLE.
- `src/platform/events/server.ts` — the single shared event bus (identity now uses it).
- `RealtimeMessageSignal.type` is now `message.created | message.updated`; the subscriber listens to both.
- `scripts/lib/sql-lint.mjs`: `conversation_counters` and `message_revisions` added to the server-only allow-list.

## Verified (executed)

- `tsc --noEmit` clean; `eslint .` 0 errors (2 pre-existing react-hooks warnings in ChatScreen); `vitest run` 80 files / 777 tests pass.
- `next build` succeeds (all 6 chat routes compile); `check-client-bundle` OK.
- `tools/local-db-verify.sh` on PostgreSQL 16 + pgTAP: migrations 1-14 apply; pgTAP 001-012 all pass (012_chat: 53 assertions).
- Static: `check:migrations`, `check:sql`, `check:boundaries`, `check:secrets`, `check:wiring`.

## Also fixed while verifying

- All 54+ pre-existing lint errors (shared Supabase client typing, unused imports, `<a>` -> `Link`, async handlers, ...).
- The service-role key NAME leaked into a client chunk (env schema bundled with the browser client): `platform/config/public-env.ts` now holds the browser-safe half.

## Still to do for this module

1. Unit tests for the new adapters (fake Supabase client): keyset paging, window rule, row mapping.
2. Hook `registerNotificationHandlers` (needs `sources.conversations` = `getConversationAudience()`; calendar/learning sources do not exist yet).
3. Pass a Realtime subscriber to `ChatScreen` (browser client); polling every 15 s is the fallback today.
4. Replace `attachmentsUnavailable` in `server.ts` with the real FilesPort when the files backend exists; add the
   `message_attachments.file_id` foreign key in the files migration.
5. Open owner decision: keep a revision for sender deletes? (v1 keeps none.)
