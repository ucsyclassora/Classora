# Classora — handoff to the next Claude chat (RC3-WIP → deployable v1.0.0)

Reply to the owner in **Burmese** (technical identifiers stay English). Owner's goal: finish everything below, then give a
deployable `Classora-v1_0_0-final.zip` + a short deploy checklist. This is the owner's "final step".

## 0. How to work (lessons from the previous chats — they ran out of tool budget twice)

1. Unzip the uploaded zip to `/home/claude/rc`, `npm install` (registry works, takes ~30 s). **Do not start coding before this.**
2. **Package early and often.** After EVERY finished module: `zip` (exclude `node_modules`, `.next`, `tsbuildinfo`, `next-env.d.ts`) →
   copy to `/mnt/user-data/outputs/` → `present_files`. Never end a turn with unpackaged work.
3. Real toolchain is available — use it, do not simulate:
   - `npx tsc --noEmit`, `npx vitest run` (~30 s), `npx eslint .`, `npm run check:boundaries|wiring|migrations|sql|secrets`,
     `NEXT_TELEMETRY_DISABLED=1 npx next build` with dummy env (NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY).
   - Real Postgres for migrations/pgTAP: `apt-get update && apt-get install -y postgresql postgresql-contrib postgresql-16-pgtap`,
     `pg_ctlcluster 16 main start`, then `su postgres -c "cd /home/claude/rc && PGUSER=postgres tools/local-db-verify.sh"`
     (applies `tools/local-supabase-shim.sql` + all migrations + every pgTAP file). The shim is LOCAL ONLY.
4. Work in small verified steps: migration → pgTAP → adapter → composition root → route files → `check:wiring --write` → tsc/vitest/build.
5. Update `docs/integration/ROUTE_TABLE.md` with `node scripts/check-api-wiring.mjs --write` after adding routes.

## 1. Current state (verified at hand-off)

tsc clean · vitest 80 files / 777 tests · `next build` compiles · migrations 0001–0013 + pgTAP 001–011 (all pass on PG16).
Working end-to-end backend: identity/auth, classroom (years/subjects/memberships), feed (announcements, notepad), notifications.
**Templates to copy:** `src/modules/feed/**` + `supabase/migrations/20261214000011_announcements.sql` (user-scoped RLS writes),
`src/modules/notifications/**` + `…000013_notifications.sql` (+ service-role-only writes through an `ops.*` function and an
allow-listed `adapters/ops-*.ts` file), and `supabase/tests/database/011_notifications.sql` (pgTAP layout).

## 2. Rules that must hold (checked by scripts/CI)

- Modules import each other ONLY via `@/modules/<name>` (index). `src/app` imports only module indexes. Client components never import an index that reaches server code.
- Service-role client (`getServiceClient`) only in `src/platform/**` and files named `ops-*.ts` (IR-6). Prefer user-scoped client + RLS.
- Every table: `select private.harden_table('public.x')`, restrictive `b_approved` policy, explicit minimal grants (column-level for update/insert),
  `private.touch_updated_at`, year-freeze trigger `private.block_if_year_archived()` where year-scoped. Migrations are additive — never edit an applied one.
- Privileged writes = `ops.*` security-definer function, `revoke all … from public, anon, authenticated, service_role; grant execute … to service_role`.
- Every new migration needs a pgTAP file (`supabase/tests/database/0NN_*.sql`) covering: owner/other-member/pending/non-member access, forbidden columns, idempotency.
- No Drive IDs/URLs/tokens ever reach clients. Notification payloads are metadata only (<2048 bytes).
- Timestamps used as keyset cursors must be millisecond-precision in the DB (see notifications `created_at` default) — the API cursors are ISO ms.

## 3. REMAINING WORK (in priority order)

### 3.1 communication (chat) — pages `/chat`; code: `src/modules/communication/**` (service, http, ports, in-memory repo exist; NO adapter/migration/routes)

- Migration `0014`: `conversations` (class/subject/private; `user_low/user_high` for private; partial unique indexes; atomic find-or-create),
  `conversation_user_state` (monotonic read pointer), `messages` (`client_message_id` unique per conversation+sender, `payload_fingerprint`,
  per-conversation `seq` as cursor, soft delete → body `[deleted]`, `deleted_at/by`), `message_attachments` (index on file_id). RLS via a
  `private.can_access_conversation()` helper using memberships/enrollments **time windows** (D-028: `joined_at/ended_at`, enrollment `created_at/ended_at`).
  Read `docs/proposals/member-5/SCHEMA_PROPOSAL.md`, `INTEGRATION_NOTES.md`, `src/modules/communication/ports.ts`, `docs/architecture/source/RLS_POLICY_DESIGN.md`.
- Adapters for `ChatRepository`, `ConversationDirectory`; year provisioning (`provisionYearConversations` on year.activate / subject.create — events missing from `DomainEvent`; use a DB trigger or call from classroom service).
- Routes per `docs/proposals/member-5/API_WIRING.md`: `conversations`, `conversations/private`, `conversations/[id]/messages`, `conversations/[id]/read`, `messages/[id]` (PATCH/DELETE), `messages/[id]/moderate`.
- Realtime: private channels + `supabase_realtime` publication; `message.updated` signal for edit/delete (proposal item 2). Rate limiter must be a process singleton (see notifications/server.ts pattern).
- Hook `message.new` notifications through `registerNotificationHandlers` (needs `NotificationSources.conversations`).

### 3.2 schedule (calendar) — `/calendar`; code: `src/modules/schedule/**` (no adapter/migration/routes)

- Migration `0015`: `events` (all_day = classroom-midnight→next midnight exclusive), `event_participants` (atomic replace keeping RSVP), `reminders`
  (`unique(user_id, dedupe_key)`, compare-and-set transitions). Visibility rule D-028 (see `src/modules/schedule/visibility.ts`).
- Routes: `events`, `events/[id]`, `events/[id]/cancel`, `events/[id]/rsvp`, `reminders`, `reminders/[id]`.
- Register reminder job handler (`REMINDER_JOB_TYPE`) **and** `registerScheduleHandlers` — the job registry in
  `src/app/api/v1/internal/jobs/run/route.ts` is currently EMPTY (no handlers registered anywhere).
- Feed currently shows announcements only → add schedule items to `/feed` (kind `event`) after this module exists.
- `event.created`, `event.reminder`, `assignment.due_soon` notifications depend on this.

### 3.3 files — `/files`; code: `src/modules/files/**` (domain, service, http/routes.ts, in-memory kit exist; NO adapter/migration/mounted routes)

- Read `docs/proposals/member-4/SCHEMA_PROPOSAL.md`, `API_PROPOSAL.md`, `FOUNDATION_CHANGE_REQUEST.md`, `src/shared/contracts/files.ts` + `personal-drive.ts` (D-V2-003: client states `sharing` only_me/class/subject; server derives the Drive).
- Migration `0016`: folders, files (+ versions), upload sessions (resumable, `upload_state`), grants/shares, file references; RLS from `domain/access.ts`.
- Routes: `/files`, `/files/uploads` (init, complete, cancel; **Idempotency-Key required**), `/files/[id]` (rename/visibility/delete), `/files/[id]/download` (stream via Drive gateway, headers from `http/download-headers.ts`), `/folders`, `/files/upload-options` (UploadBox calls it), shares endpoint proposed by UI.
- `FilesPort` (`assertAttachable`, `canRead`) must be implemented for learning/notes/communication attachments.
- Rate limit `uploadInit`. Server must sniff MIME (`domain/sniff.ts`) on complete.

### 3.4 drive (Google Drive) — `/drive`; code: `src/modules/drive/**` (OAuth client, crypto, gateway/google.ts, handlers exist; no adapter/migration/routes)

- Tables for Owner Drive connection + personal Drive connections with **encrypted refresh tokens** (`GOOGLE_TOKEN_ENCRYPTION_KEY`, AES-GCM in `crypto.ts`); server-only (service role / ops functions), never selectable by clients.
- Routes: OAuth start/callback, status, disconnect, personal-drive endpoints (see `drive/http/handlers.ts` + `docs/proposals/member-4/API_PROPOSAL.md`). Callback must validate state/CSRF.
- With all GOOGLE_* env empty the gateway stays `disabled` — keep that as the safe default and show `DRIVE_NOT_CONNECTED` in upload-options.
- Deploy-time: Owner creates the Google Cloud OAuth client; redirect URI = `${NEXT_PUBLIC_APP_URL}/api/v1/drive/callback` (confirm the exact path in the handler).

### 3.5 archive & retention — `/archive`; code: `src/modules/archive/**` (domain states/manifest/verification/restore/retention/deletion, http/routes.ts; no adapter/migration/routes)

- Tables: archive runs, manifests, backup/verification/restore-test records, retention, deletion requests (**permanent deletion must NEVER be a background job** — INV-11).
- Read `docs/architecture/source/AUDIT_AND_RETENTION_POLICY.md`. Year archive flow ties to classroom `academic-years/{id}/activate` + `block_if_year_archived`.
- Needs files + drive finished first (backup of binaries).

### 3.6 learning (lessons/assignments/submissions/grades) and notes

- `/lessons`, `/assignments`, `/notes`, `/admin/learning/**` pages call server actions that resolve deps with `resolveLearning()/resolveNotes()`.
  **`registerLearningDeps()` / `registerNotesDeps()` are never called anywhere**, so these modules currently answer SERVICE_UNAVAILABLE (by design: no in-memory fallback).
- Write Supabase repositories for the ports in `src/modules/learning/ports/*` and `src/modules/notes/ports/index.ts`, migrations (`0017` learning, `0018` notes; see `docs/proposals/member-3/PERSISTENCE_REQUIREMENTS.md`, `API_PROPOSALS.md`),
  RLS (students see own submissions/grades only; staff per permission; archived years read-only), and register the factories at the composition root
  (e.g. `src/instrumentation.ts` or a module-level import used by the pages) with ClassroomPort, FilesPort, audit, event bus.
- Add routes if the member-3 API proposal lists HTTP endpoints (`modules/learning/http/handlers.ts`, `administration/learning/http/handlers.ts`); mount them.
- Emit `assignment.published`, `assignment.due_soon`, `grade.released` notifications (NotificationSources.learning) and register event-bus handlers.

### 3.7 Smaller open items

- **Notifications:** unit tests for `supabase-notification-repository.ts`; verify the keyset `.or(created_at.lt…,and(created_at.eq…,id.lt…))` filter against real PostgREST (ISO timestamps with `:`/`+` may need quoting) — consider replacing by an `ops`/RPC or a view; account.approved/rejected/suspended notifications are not emitted yet (hook into identity status change); `Idempotency-Key` on `POST /announcements` is accepted but not enforced.
- **Jobs:** `POST /api/v1/internal/jobs/run` is POST-only with Bearer `CRON_SECRET`. Vercel Cron issues **GET** — either add a GET adapter (same auth) + `vercel.json` crons, or trigger it from a GitHub Actions schedule. No `vercel.json` exists yet.
- **Rate limiter:** in-memory (per-instance). For multi-instance production decide D-012 (shared store, e.g. Upstash/Postgres) — document if left as is.
- **Lint:** 54 errors / 4 warnings (`npx eslint .`): mostly `no-unnecessary-type-assertion` and `no-unsafe-*` from untyped Supabase clients (run `npm run db:types` against local Supabase or hand-type), plus `consistent-type-imports`, `no-misused-promises`, `unbound-method` (AppShell), 3× `no-html-link-for-pages`, 2× `react-hooks/exhaustive-deps`.
  Goal: 0 errors, then make `STRICT_BUILD` default-on in `next.config.ts` (or set `STRICT_BUILD=1` in Vercel).
- **DB types:** `src/shared/db/database.types.ts` does not exist; generate with `npm run db:types` once Supabase CLI/Docker is available.
- **E2E:** `tests/e2e/*.spec.ts` (Playwright) never run; run against `next start` + local Supabase if possible, or document as not run.
- **Docs:** update `docs/ROADMAP.md`, `docs/integration/A_PROGRESS.md`, `FINAL_PROGRESS.md`, `CHANGELOG.md`, `ROUTE_TABLE.md`; bump `package.json` version to `1.0.0`.
- **Security hardening noted in next.config.ts:** nonce-based CSP not yet added (do after pages are stable).

## 4. Definition of done (only then call it "final")

1. `tsc` 0 errors · `eslint` 0 errors · `vitest` all pass · `check:*` all pass · `next build` with `STRICT_BUILD=1` passes.
2. `tools/local-db-verify.sh` passes with new migrations; every new table has RLS + pgTAP.
3. Every sidebar page (`/files /drive /archive /chat /calendar /notifications /lessons /assignments /notes /admin/learning`) has a mounted, tested backend — no 404 API calls (`npm run check:wiring` + grep `src/**/api.ts` paths against `ROUTE_TABLE.md`).
4. Job registry has handlers registered; cron trigger decided and documented.
5. Final deliverable: zip in `/mnt/user-data/outputs` + `docs/runbooks/deploy-vercel-supabase.md` updated with: required env vars (`.env.example`), `supabase link` + `supabase db push`, exposed schemas must include `ops`,
   owner bootstrap (`docs/runbooks/owner-bootstrap.md`), Supabase Auth redirect URLs, CRON_SECRET, Google OAuth setup, smoke-test list (register → approve → login → feed → announcement → notification → upload → chat → event).
6. Be honest in the final report: list what was verified with real tools vs. not run (no live Supabase, no Playwright, etc.).
