# RLS_POLICY_DESIGN.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/RLS_POLICY_DESIGN.md` · Git: `docs/architecture/RLS_POLICY_DESIGN.md`
> Version 0.1 · 2026-12-10 · Design only; no executable SQL is approved or produced. Supabase behavior statements marked **(verify)** must be checked against the live project in the security spike (S-1…S-4, `IMPLEMENTATION_SEQUENCE.md`).

## 1. Model [C]+[R]
- **Roles in Postgres:** `anon` (no table access at all), `authenticated` (RLS applies), `service_role` (**bypasses RLS**).
- **Default path:** server code uses a **user-scoped client** (the user's JWT from the cookie session) so RLS is always a second line of defense. The service client is confined to the `ops.*` functions and server-only tables (§6).
- **Because `service_role` bypasses RLS,** invariants that must hold for every caller (archive read-only, immutability, one-Owner, score bounds, retention rules) are implemented as **constraints and triggers**, not only policies.
- **Policy shape:** every `public` table gets (1) RLS enabled, (2) a RESTRICTIVE baseline policy, (3) PERMISSIVE policies for the specific allowed cases. No permissive policy ⇒ deny. Policies call `(select auth.uid())` once per statement (initplan caching) **(verify)**.
- **Never** read role/status/permissions from JWT claims or `user_metadata` inside a policy (client-influenceable, stale). Always read `profiles`/grants through `private` definer helpers.

## 2. Helper functions (schema `private`; `SECURITY DEFINER`, `STABLE`, `SET search_path = ''`)
| Function | Returns | Notes |
|---|---|---|
| `private.is_approved(p_user)` | boolean | `account_status = 'approved'` |
| `private.role_of(p_user)` / `private.role_rank(role)` | app_role / int | used by rank rule |
| `private.has_permission(p_user, p_key)` | boolean | Owner → true; Senior Admin → catalog default; Admin → active grant; Member → false |
| `private.is_year_member(p_user, p_year)` | boolean | membership row with `ended_at IS NULL` |
| `private.was_year_member(p_user, p_year)` | boolean | any membership row (history) |
| `private.year_is_active(p_year)` | boolean | `status = 'active'` |
| `private.is_enrolled(p_user, p_subject)` | boolean | active enrollment |
| `private.can_access_conversation(p_user, p_conv)` | boolean | class → member of year; subject → enrolled; private → `p_user IN (user_low, user_high)` |
| `private.can_read_note(p_user, p_note)` | boolean | owner, share target, or `class` + year member; **no role clause** |
| `private.can_read_file(p_user, p_file)` | boolean | defined late (migration 0014); see §5 |
| `private.can_read_submission(p_user, p_sub)` | boolean | student, or `submissions.view_all`/`grades.manage` |
Grants: `EXECUTE` revoked from `PUBLIC`/`anon`; granted to `authenticated` (needed by policies). Functions never accept a caller-supplied "acting user" from the client: policies pass `(select auth.uid())`; only `ops`/test code passes explicit ids.

## 3. Baseline policies on every protected table
1. **B-APPROVED (RESTRICTIVE, `FOR ALL`, `TO authenticated`)** — `USING/WITH CHECK (private.is_approved((select auth.uid())))`. Result: pending/rejected/suspended/disabled users receive nothing from protected tables regardless of other policies.
   - *Exceptions (no B-APPROVED):* `profiles` (own-row SELECT so onboarding pages work), `classroom` (minimal read for the status page).
2. **B-WRITABLE-YEAR (RESTRICTIVE, `FOR INSERT/UPDATE/DELETE`)** on year-scoped tables — `WITH CHECK (private.year_is_active(academic_year_id))`. Mirrored by trigger `block_if_year_archived` for service-role paths (ADR-016).
3. **B-NO-ADMIN-READ** is a *design rule*, not a policy: private tables (`notes`, `messages`, private `conversations`, private `files`, other users' `submission_versions`) contain **no** clause granting a role-based read.

## 4. Archive-aware reads [C]+[R] (REQ-042/043)
For year-scoped content in an `archived` year, SELECT is allowed only if **all** hold: `is_approved(auth.uid())` **and** `was_year_member(auth.uid(), year)` **and** the row is the user's own/shared-with-them/class-visible per its normal rule. For an `active` year, `is_year_member` (current) replaces `was_year_member`. A user who left mid-year keeps access to their own historical content but loses *current* access (membership `ended_at` set). Admin-level archive visibility = current admin permission (`archive.view`) on **metadata only** (runs, manifests, counts) — never private content (INV-09/10). Membership edge cases: D-028.

## 5. Table-by-table policy design
Abbreviations: **AP** approved · **YM/WYM** current/historical year member · **YA** year active · **P(x)** `has_permission(auth.uid(), x)` · **own** = row's owner/user column equals `auth.uid()` · **ops** = no client policy; write only through `ops`/service. All rows additionally subject to B-APPROVED unless noted.

### Platform
| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `system_state` | none (deny) | ops | ops | none |
| `permission_catalog` | AP + role ≥ admin | none | none | none |
| `admin_permission_grants` | own grants, or P(`admins.manage_permissions`) | ops | ops | none |
| `audit_events` | P(`audit.view`) | ops (definer only) | **none (blocked, trigger)** | **none (blocked, trigger)** |
| `idempotency_keys` | none | server only | server only | server cleanup job |
| `background_jobs` | none | server only | server only | server cleanup |

### Identity & classroom
| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | own row (any status); others via directory view/function for AP users (D-026) | none (auth trigger) | own, columns `display_name, preferred_locale, theme_preference, avatar_file_id` only; role/status via ops | none |
| `classroom` | any authenticated (minimal fields via view for non-approved) | none (seeded) | P(`classroom.manage`) | none |
| `academic_years` | AP | ops (`years.manage`) | ops | none |
| `academic_year_memberships` | own, or P(`memberships.manage`) | ops (`memberships.manage`) | ops (end membership) | none |
| `academic_year_member_snapshots` | own, or P(`archive.view`) | ops (archive transition) | none (immutable) | none |
| `subjects` | AP and (YM or WYM of year) | P(`subjects.manage`) AND YA | P(`subjects.manage`) AND YA | none (deactivate instead) |
| `subject_enrollments` | own, or P(`enrollments.manage`) | P(`enrollments.manage`) AND YA | same (set `ended_at`) | none |

### Learning & notes
| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `lessons` | published: YM/WYM eligible; draft: author or P(`lessons.manage`) | P(`lessons.manage`) AND YA | author or P(`lessons.manage`), YA | soft-delete via UPDATE only |
| `lesson_resources` | follows parent lesson | follows lesson write rule | same | same |
| `assignments` | published: eligible; draft: P(`assignments.manage`) | P(`assignments.manage`) AND YA | same (trigger freezes `max_score`) | soft-delete via UPDATE |
| `submissions` | own, or P(`submissions.view_all`) | own (`student_id = auth.uid()`) AND YA AND assignment open | none | none |
| `submission_versions` | `can_read_submission` | own AND YA AND assignment open (version_no via function) | **none (immutable)** | **none** |
| `submission_version_files` | same as version | same as version | none | none |
| `grades` | P(`grades.manage`), or own submission AND `released_at IS NOT NULL` | P(`grades.manage`) AND YA (via function) | same (via function; revision row required) | none |
| `grade_revisions` | same as `grades` | via grade function only | **none** | **none** |
| `notes` | `can_read_note` | own AND YA | own AND YA | own (soft) |
| `note_shares` | note owner or the share target | note owner AND note `shared` | note owner (revoke) | note owner |

### Files, Drive, archive
| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `drive_connections` | **none** (all client privileges revoked) | ops | ops | ops |
| `folders` | owner, explicit grant (inheritance D-019), class-visible per year rule, `admin_only` with P(`files.view_admin_only`) | owner (YA if year-bound) | owner / `write` grantee | owner (soft) |
| `files` | `can_read_file` (metadata only; Drive IDs absent) | owner; `upload_state` starts `pending` | owner for name/visibility/folder; `upload_state` only via ops | owner (soft); P(`files.moderate`) for class-visible |
| `file_versions` | same as `files` | server (upload init) | ops (state) | none |
| `drive_objects` | **none** | ops | ops | ops |
| `file_permissions` | owner of target, grantee (own row) | owner of target or `write` grantee with re-share right (D-019) | owner (revoke) | owner |
| `upload_sessions` | **none** | ops | ops | ops |
| `archive_runs`, `backup_runs`, `backup_verifications`, `restore_tests`, `archive_retention`, `deletion_approvals` | P(`archive.view`) (location/evidence columns excluded by view) | ops | ops | none |

### Communication, schedule, notifications
| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `conversations` | `can_access_conversation` (private: **participants only**) | class/subject: ops (seed per year); private: authenticated via find-or-create function (caller must be `user_low`/`user_high`, same-year members) | none | none |
| `conversation_user_state` | own | own | own | own |
| `messages` | `can_access_conversation` AND (year active → current member; archived → WYM) | sender = `auth.uid()` AND `can_access_conversation` AND YA | sender within D-017 window; marks edit via function | soft-delete: sender (D-017) or P(`chat.moderate`) **class/subject only** |
| `message_revisions` | **none** | trigger/definer | none | none |
| `message_attachments` | follows message | sender of message | none | none |
| `events` | by `visibility` (`class` → year member; `subject` → enrolled; `invited` → participant) | P(`events.manage`) AND YA | same | soft-cancel via UPDATE |
| `event_participants` | own row, or event creator/`events.manage` | creator/`events.manage` | own `rsvp` | creator/`events.manage` |
| `reminders` | own | own (for events/assignments they can read) | own (cancel) | own |
| `notifications` | recipient only | ops/jobs only | recipient: `read_at` only | recipient (or expiry job) |
| `notification_preferences` | own | own | own | own |

**File access function (migration 0014).** `can_read_file(user, file)` = `is_approved` AND `deleted_at IS NULL` AND `upload_state='complete'` AND any of: owner; active explicit/inherited grant (`file_permissions`, D-019); `visibility='class'` AND year member (WYM if archived); `visibility='admin_only'` AND P(`files.view_admin_only`); **referenced-by** — lesson resource of a published lesson the user may read; a submission version the user may read; an attachment of a message in a conversation the user may access. The referenced-by branches are separate small functions (`private.file_via_lesson`, `…_via_submission`, `…_via_message`) so each module owns its branch and `files` never imports other modules. `private` files with no grant/reference are readable by the owner only.

## 6. Service-role and `ops` boundary [C]+[R]
The service client may be used **only** for:
1. Every `ops.*` function in `DATABASE_SCHEMA.md` §8.
2. Server-only tables: `drive_connections`, `drive_objects`, `upload_sessions`, `idempotency_keys`, `background_jobs`, `message_revisions`, `system_state`.
3. Job processing (`background_jobs` claim/complete; notification/reminder generation).
4. Auth Admin API: global sign-out on suspend/disable, email-confirmation resend administration.
Everything else uses the user-scoped client. Lint rule IR-6 and a test that greps the client bundle for `SUPABASE_SERVICE_ROLE_KEY` enforce this. Service code that *reads* private content with the service client is a review blocker.

## 7. Realtime authorization [R] (verify in spike S-2)
- Subscribe **only** to the active conversation channel `conv:<conversation_id>` and a per-user `user:<user_id>` notification channel; unsubscribe on unmount/route change.
- Prefer **signal-only broadcast**: a DB trigger broadcasts `{type, conversation_id, message_id, created_at}` on a **private** channel; clients then fetch the message through the RLS-protected API. No message body travels over Realtime (privacy, and tolerant to authorization lag).
- Private-channel join/send authorization uses RLS on `realtime.messages` with the same `can_access_conversation` helper + `is_approved`.
- Postgres-Changes on `messages` is **not** recommended initially (per-subscriber RLS evaluation cost, replication of full rows).
- Suspension/disable: server calls global sign-out; short JWT lifetime bounds exposure of already-open sockets; because payloads are signal-only and fetch is RLS-checked, a lingering socket yields no content. Test: suspended user keeps an open socket ⇒ receives no readable data.

## 8. Other exposure surfaces
- **Data API (PostgREST):** expose only `public`; keep `private` and `ops` out of the exposed-schema list (or, for `ops`, `EXECUTE` limited to `service_role`) **(verify)**. Review default privileges for new tables/functions (D-036).
- **Views:** security-invoker views only; any definer view must be reviewed like a definer function. Member-directory and archive-metadata views omit sensitive columns.
- **Supabase Storage:** not used (Drive is the file store). Confirm no public buckets exist; if enabled later, it needs its own design.
- **Anonymous sign-ins:** disabled.
- **Caching:** all authenticated responses `private, no-store`.

## 9. RLS/DB test plan (pgTAP; run in CI against a local Supabase) [R]
For **each** table: (a) `anon` sees/changes nothing; (b) each of pending/rejected/suspended/disabled/approved-member/admin/senior_admin/owner gets exactly the §5 outcome for SELECT/INSERT/UPDATE/DELETE; (c) cross-user IDOR (change the id in the row) denied; (d) archived-year writes rejected for authenticated **and** service role; (e) immutability tables reject UPDATE/DELETE for every role; (f) column privileges on `profiles`; (g) definer functions: `search_path` pinned, `EXECUTE` grants match the design, each rejects an unauthorized actor; (h) coverage check — a CI query fails if any `public` table has RLS disabled, or has no policy and is not on the server-only allow-list. Tests are *specified* here; none has been run.
