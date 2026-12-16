# Member 5 handoff report: Communication & Schedule

Branch `feature/member-5-communication-schedule`. The supplied Foundation had no `.git`; I ran `git init` on it and
made a local baseline commit ("Foundation v0.1.0 as supplied"), so the diff of this branch against that baseline is
exactly Member 5's work. That baseline is **not** the team's history: apply these files onto the real repository.
Nothing was pushed, deployed or run against Supabase, Google, email or any provider.

## 1. Features actually implemented (code exists and was exercised as stated in section 7)

**Chat** - class, subject and private conversations; access rules (membership, enrollment, archive windows);
find-or-create private chat; paged history; idempotent send; edit within 15 minutes; sender delete (tombstone);
moderator delete (class/subject only, audited); read state and unread counts; attachment access resolver for Files;
Realtime subscription helper; chat screen.
**Calendar** - class/subject/invited events; create/update/cancel (cancel audited, idempotent); RSVP; reminders for
events and assignments with a delivery job body; month grid + agenda + manager form; Asia/Yangon time handling.
**Notifications** - internal `notify` with per-type payload allow-list, dedupe and preferences; handlers for private
message, event created, assignment published, grade released, account approved; list/unread/mark-read; preferences;
announcements (permission, idempotency, rate limit, audit, byte-size limit); notifications screen.
All three: HTTP handlers for every catalog endpoint of section 3.5 as framework-neutral functions, English/Burmese
text, light/dark, responsive, loading/empty/error/permission-denied states.

**Not implemented / not claimed:** any Supabase repository (no approved tables), route files under `src/app/api`,
live Realtime wiring in the page, file picker for attachments, email/push, recurrence, read receipts, presence.
No persistence is claimed anywhere.

## 2. Files added

All files are new; no existing file was modified. Full list: `CHANGED_FILES.md` (generated from git). Locations:
`src/modules/{communication,schedule,notifications}/**`, `src/app/{chat,calendar,notifications}/**` (page.tsx,
plus `src/app/chat/viewer.ts` and `denied.tsx` shared by the three pages), `docs/proposals/member-5/**`.

## 3. Existing shared contracts reused

`UserId, AcademicYearId, SubjectId, FileId, ConversationId, MessageId, EventId, NotificationId, AssignmentId`;
`AuthContext, AuthorizationService, ClassroomPort, FilesPort, FileReferenceResolver, AuditService, EventBus,
DomainEvent` (message.created, event.created, year.archived, assignment.published, grade.released,
account.status_changed); `Conversation, Message, MessagePage, SendMessageRequest, FindOrCreatePrivateConversation,
RealtimeMessageSignal, CalendarEvent, CreateReminder, Notification, NOTIFICATION_TYPES, ProfileSummary, Subject,
AcademicYear, appError/ok/err, ERROR_CODES, PageQuery, Instant, CLASSROOM_TIMEZONE`; permissions `chat.moderate,
events.manage, notifications.broadcast`; platform `withApi, parseJsonBody, parseQuery, runIdempotent, hashRequest,
RATE_LIMIT_RULES, createInMemoryRateLimiter, requireApproved/requirePermission/notFound, JobHandler`.
Platform code was imported, never edited.

## 4. New module-local types and why they are not shared

Request bodies/shapes for event create/update/range, RSVP, reminder response, notification read/preferences/
announcement (`schedule/schemas.ts`, `notifications/schemas.ts`, `communication/schemas.ts`): the contracts do not
define them. Repository records and directory ports (`*/ports.ts`): persistence is unapproved. UI api clients and
catalogs: presentation only. Proposals to promote them: `CONTRACT_PROPOSAL.md`, `API_PROPOSAL.md`.

## 5. Shared contract / permission / API / schema changes proposed

`SCHEMA_PROPOSAL.md`, `API_PROPOSAL.md`, `CONTRACT_PROPOSAL.md`, `API_WIRING.md`, `DEPENDENCY_REQUEST.md`,
`FOUNDATION_CHANGE_REQUEST.md`. No new permission is needed.

## 6. Database tables referenced

Existing (migrations 001-008): `ops.enqueue_job` / `background_jobs` (reminder job, through the `JobScheduler` port),
`idempotency_keys` (announcements, existing store), `audit_events` (existing audit service), and for the directory
adapters that are **not written**: `academic_year_memberships`, `subject_enrollments`, `subjects`, `profiles`.
Proposed only (not in any migration): `conversations, conversation_user_state, messages, message_attachments,
events, event_participants, reminders, notifications, notification_preferences`. No SQL was issued.

## 7. Tests: exact commands and status

| Check                                                  | How it was run                                                                                                                                                      | Result                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Unit tests                                             | `node run-tests.cjs <repo> src/modules` - **a stand-in runner I wrote** (esbuild bundle + `node:test` + a small `vitest` shim). Real Vitest could not be installed. | 81 tests, 24 suites, 81 pass, 0 fail                                                              |
| Same runner on Foundation tests (sanity of the runner) | `src/platform src/shared tests/unit`                                                                                                                                | 125 pass, 0 fail                                                                                  |
| Typecheck                                              | `tsc` 6.0.3 with the repo `tsconfig.json` strictness plus **hand-written stubs** for react, next, supabase, vitest                                                  | 0 errors in Member 5 files; 8 errors, all in Foundation files, caused by my stubs                 |
| Browser behaviour                                      | esbuild browser bundle + Chromium (Playwright) with fake APIs: 17 scenarios                                                                                         | 17 pass; only console errors were the missing `/brand/logo.*` files of the Foundation shell       |
| Screenshots                                            | 24 (3 screens x en/my x light/dark x desktop/mobile), reviewed by eye                                                                                               | layouts fine; Burmese rendered by the sandbox font                                                |
| `node scripts/check-boundaries.mjs`                    | real repo script                                                                                                                                                    | OK (145 files)                                                                                    |
| `node scripts/check-secrets.mjs`                       | real repo script                                                                                                                                                    | OK (218 files)                                                                                    |
| `node scripts/check-migrations.mjs`                    | real repo script (static)                                                                                                                                           | OK (8 files)                                                                                      |
| Prettier                                               | `prettier --check` on my files with the repo config                                                                                                                 | pass. The supplied Foundation itself fails `prettier --check .` in 77 files; I did not touch them |

**Not run (blocked: package installs are disabled for this account, `npm` cannot reach the registry):** `npm ci`,
`npm run lint` (ESLint with typescript-eslint is not installed), `npm test` / `test:coverage` with real Vitest,
`npm run build` (Next.js), `check:bundle`, `db:reset`/`db:test`, Playwright e2e against the Next app.
The stand-in runner and stubs are _not_ a substitute for CI. Please run `npm ci && npm run format:check && npm run
lint && npm run typecheck && npm run test:coverage && npm run build` first; to let me do it, allow package installs
in the network settings (a new chat picks that up).

## 8. UI routes and navigation needing Member 1

`/chat`, `/calendar`, `/notifications` exist as pages (server-side gate in `src/app/chat/viewer.ts`) wrapped by the
temporary `SectionShell`. Navigation table, deep links and badge endpoint: `INTEGRATION_NOTES.md`. API route files:
`API_WIRING.md`.

## 9. Known gaps, blockers, and what cannot be tested end to end

- No persistence adapters, so nothing here is proven against a database, RLS, Realtime auth or the job runner.
- No route files, so the screens' real `fetch` calls will 404 until Member 1 wires them (screens accept an injected
  `api`; that is how they were tested).
- Realtime for chat is a helper that is not yet given to the page; polling (15 s) is the working path.
- Possible Vitest problem with `.tsx` under `jsx: preserve` (unverified, see FOUNDATION_CHANGE_REQUEST.md).
- Ordering by `(created_at, id)` can skip a concurrently committed message; a `seq` column is proposed.
- Edits/deletes do not trigger live updates. Reminders do not move when an event is rescheduled.
- Burmese strings are first drafts and need native review. No icon library, so labels are text only.
- Attachment sending is not in the composer (needs Member 4's picker); display and access control are done.
