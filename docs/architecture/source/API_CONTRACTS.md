# API_CONTRACTS.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/API_CONTRACTS.md` · Git: `docs/architecture/API_CONTRACTS.md`
> Version 0.1 · 2026-12-10

Request/response **schemas** for core entities are in `SHARED_CONTRACTS.md`. This file fixes the cross-cutting rules and the endpoint catalog. Each member's "first response" (per their prompt) supplies the field-level schema for their endpoints; Member 1 approves them against this catalog before coding. No endpoint outside this catalog may be created without Member 1's approval.

## 1. Cross-cutting rules [R]
| Topic | Rule |
|---|---|
| Style | Route Handlers under `/api/v1/<module>/…`; Server Actions allowed for UI mutations but they **wrap the same service function** and return the same `Result`. Services are the contract; adapters are thin. |
| Envelope | Success `{ ok: true, data, meta? }`; failure `{ ok: false, error: { code, message, details?, retryAfterSeconds?, requestId } }`. |
| HTTP map | 200/201 OK/created · 204 no content · 400 malformed · 401 `UNAUTHENTICATED` · 403 `ACCOUNT_*`/`FORBIDDEN`/`OWNER_PROTECTED`/`REAUTH_REQUIRED` · 404 `NOT_FOUND` · 409 `CONFLICT`/`ARCHIVE_READ_ONLY` · 412 `PRECONDITION_FAILED` · 413 · 415 · 422 `VALIDATION_FAILED` · 429 `RATE_LIMITED` (+`Retry-After`) · 502 `UPSTREAM_ERROR` (Drive) · 503 · 500 `INTERNAL`. |
| Existence oracle | For single-resource reads/writes the caller may not be entitled to see, return **404 `NOT_FOUND`**, not 403. 403 is for known-to-exist admin surfaces. |
| Safe messages | Messages never echo SQL, stack traces, Drive IDs, tokens, or other users' data. Validation `details` carry field path + issue code only. |
| Validation | Zod `.strict()` on all write bodies (unknown keys ⇒ 422, never silently ignored — blocks mass assignment). Query strings validated too. Max body sizes per route (default 64 KB; uploads use Drive, not the app). |
| Auth | Every route except §3 "public" requires a valid session. Status gate = `approved` except onboarding routes. |
| Pagination | `?limit` (default 30, max 100) + opaque `?cursor`; messages use `?before=<cursor>` with default limit **30** (REQ-031). No offset pagination on growing tables. |
| Idempotency | `Idempotency-Key: <uuid>` header required on POSTs that create non-natural-key resources or start jobs (marked **IK**). Same key + same body ⇒ replay stored result; same key + different body ⇒ 422 `IDEMPOTENCY_KEY_REUSED`. Messages use `clientMessageId` instead. State transitions are naturally idempotent (repeat ⇒ 200 with current state or 409). |
| Rate limits | Defaults (proposal, tune later): login 10/min/IP+account; register 5/hour/IP + CAPTCHA; password reset 5/hour/account; message send 30/min/user; upload init 20/hour/user; admin mutations 60/min/user. Store/mechanism: D-012. |
| Re-auth | Routes marked **RA** require a recent re-authentication (≤ 10 min) → else 403 `REAUTH_REQUIRED`. |
| Caching | `Cache-Control: private, no-store` on all `/api/*` responses. |
| Audit | Column "Audit" gives the action key from `AUDIT_AND_RETENTION_POLICY.md`; the audit row is written transactionally. |
| RLS | Reads/writes use the user-scoped client; routes marked **OPS** call an `ops.*` function through the service client after app-layer checks. |
| Tests | Each route: ≥ 1 allowed-path test and denied tests for pending/rejected/suspended/disabled, wrong role, wrong owner (IDOR), archived year (where relevant). |

## 2. Required per-endpoint fields (template compliance)
Module · operation · method/path · purpose · authentication · permission · account-status requirement · resource rule · request schema · response schema · error codes · idempotency · rate limit · audit · RLS interaction · allowed/denied tests. The catalog below records the compact form; the full form is completed in each member's approved proposal and must not contradict this table.

## 3. Endpoint catalog
`P` = public (no session) · `Any` = authenticated, any status · `AP` = approved required · perm = catalog key · **OPS** · **IK** · **RA**

### 3.1 identity (Member 2)
| # | Method · Path | Auth / permission | Resource rule | Audit / notes |
|---|---|---|---|---|
| I-1 | POST `/auth/register` | P · CAPTCHA + rate limit | creates auth user; DB trigger creates `pending` member; body has no role/status | `identity.registration.created` (system) |
| I-2 | POST `/auth/login` · `/auth/logout` · `/auth/logout-all` | P / Any | `rememberMe:boolean` ⇒ persistent vs session cookie; shared-device ⇒ session cookie only | `auth.logout_all` |
| I-3 | POST `/auth/password/forgot` · `/auth/password/reset` · `/auth/email/resend` | P | non-enumerating responses (same reply whether or not the email exists) | `auth.password_reset_requested` |
| I-4 | GET `/me` | Any | own context + profile + effective permissions | — |
| I-5 | PATCH `/me/profile` | Any (pending: display name only) | allow-listed fields | — |
| I-6 | GET `/accounts?status=&role=&cursor=` | AP · `accounts.view` | — | — |
| I-7 | GET `/accounts/{userId}` | AP · `accounts.view` | 404 if not visible | — |
| I-8 | POST `/accounts/{userId}/status` body `SetAccountStatusRequest` | AP · per target status perm | rank rule, not self, Owner protected, legal transition | **OPS** `account.*` (+ `authz.denied.*`) |
| I-9 | PUT `/accounts/{userId}/role` body `ChangeRoleRequest` | AP · `roles.*` | rank rule; never to/from `owner` | **OPS** `role.changed` |
| I-10 | GET/PUT `/admins/{userId}/permissions` | AP · `admins.manage_permissions` | bounded-authority rule | **OPS** `admin.permission.*` |
| I-11 | POST `/owner/transfer` | AP · Owner · **RA** | target approved senior_admin; typed confirmation | **OPS** `ownership.transferred` |
| I-12 | GET `/directory` | AP | safe fields only (D-026) | — |

### 3.2 classroom (Member 2)
| # | Method · Path | Auth / permission | Resource rule | Audit / notes |
|---|---|---|---|---|
| C-1 | GET/PATCH `/classroom` | AP / `classroom.manage` | singleton | `classroom.settings.updated` |
| C-2 | GET/POST `/academic-years` · PATCH `/academic-years/{id}` | AP / `years.manage` | planned years editable; overlap rejected (409) | `year.created` |
| C-3 | POST `/academic-years/{id}/activate` | AP · `years.manage` | only one active (409) | **OPS** `year.activated` |
| C-4 | POST `/academic-years/{id}/archive` | AP · `years.archive` (Owner) · **RA** | freezes year, snapshots, creates archive run | **OPS** `year.archived`, `archive.frozen` |
| C-5 | GET/POST `/academic-years/{id}/memberships` · POST `…/{membershipId}/end` | AP · `memberships.manage` | user must be `approved`; `IK` on bulk add | `membership.added/ended` |
| C-6 | GET/POST `/academic-years/{id}/subjects` · PATCH `/subjects/{id}` | AP / `subjects.manage` | year active for writes | `subject.*` |
| C-7 | PUT `/subjects/{id}/enrollments` | AP · `enrollments.manage` | members of same year only | `enrollment.changed` |
| C-8 | GET `/me/years` | AP | years the caller was ever a member of | — |

### 3.3 learning + notes (Member 3)
| # | Method · Path | Auth / permission | Resource rule | Audit / notes |
|---|---|---|---|---|
| L-1 | GET `/lessons?yearId=&subjectId=` · GET `/lessons/{id}` | AP | published or manage; archive-aware | — |
| L-2 | POST `/lessons` · PATCH `/lessons/{id}` · DELETE `/lessons/{id}` (soft) | AP · `lessons.manage` or author | year active | — |
| L-3 | POST `/lessons/{id}/publish` · `/unpublish` | AP · `lessons.manage` | — | `lesson.published/unpublished` |
| L-4 | POST/DELETE `/lessons/{id}/resources` | AP · `lessons.manage` | file via `FilesPort.assertAttachable`; https URLs only | — |
| L-5 | GET/POST `/assignments` · GET/PATCH `/assignments/{id}` | AP / `assignments.manage` | `maxScore` immutable after first submission | — |
| L-6 | POST `/assignments/{id}/publish` · `/close` · `/reopen` | AP · `assignments.manage` | — | `assignment.*` |
| L-7 | POST `/assignments/{id}/submission/versions` **IK** | AP · member | self only; year active; assignment open; late policy | emits `submission` event (no audit) |
| L-8 | GET `/assignments/{id}/submission` | AP · member (own) | own versions | — |
| L-9 | GET `/assignments/{id}/submissions` | AP · `submissions.view_all` | bulk read logged | `submissions.exported` if > 1 page/export |
| L-10 | PUT `/submission-versions/{id}/grade` body `SetGrade` | AP · `grades.manage` | score ≤ max; revision row; year active | `grade.created/changed` |
| L-11 | POST `/grades/{id}/release` | AP · `grades.release` | — | `grade.released` + event |
| L-12 | GET `/grades/{id}/revisions` | AP · `grades.manage` | — | — |
| N-1 | GET `/notes` · GET `/notes/{id}` | AP | owner / share / class only | — |
| N-2 | POST `/notes` · PATCH/DELETE `/notes/{id}` | AP · owner | year active | `note.visibility_changed` |
| N-3 | PUT `/notes/{id}/shares` | AP · owner | targets are approved year members | `note.shared/share_revoked` |
| A-1 | GET `/admin/dashboard` | AP · any admin permission | aggregates only; no private content | — |

### 3.4 files, Drive, archive (Member 4)
| # | Method · Path | Auth / permission | Resource rule | Audit / notes |
|---|---|---|---|---|
| F-1 | POST `/files/uploads` **IK** body `InitUploadRequest` | AP | size/MIME allow-list; quota; year active if year-bound; returns `InitUploadResponse` | — |
| F-2 | POST `/files/uploads/{uploadId}/complete` | AP · uploader | server verifies Drive object (size, MIME sniff, md5) before `complete` | `file.*` on failure/quarantine |
| F-3 | DELETE `/files/uploads/{uploadId}` | AP · uploader | cancel + cleanup | — |
| F-4 | GET `/files` · GET `/files/{id}` | AP | `can_read_file`; 404 otherwise | — |
| F-5 | GET `/files/{id}/download` | AP | re-authorized on **every** request; streams; `private, no-store`; `nosniff`; `Content-Disposition` rules (D-003) | `file.admin_only_read` (if D-034) |
| F-6 | PATCH `/files/{id}` · DELETE `/files/{id}` (soft) | AP · owner / `files.moderate` | moderate = class-visible only | `file.deleted/moderated_removed` |
| F-7 | POST `/files/{id}/versions` **IK** | AP · owner/`write` | as F-1 | — |
| F-8 | PUT `/files/{id}/shares` · PUT `/folders/{id}/shares` | AP · owner | grantees approved; no public links | `file.shared/unshared` |
| F-9 | GET/POST `/folders` · PATCH/DELETE `/folders/{id}` | AP | cycle/depth guard | — |
| F-10 | POST `/drive/connect/start` · GET `/drive/connect/callback` · POST `/drive/disconnect` · GET `/drive/status` | AP · `drive.manage_connection` · **RA** | OAuth `state` + PKCE; least-privilege scopes | **OPS** `drive.*` |
| R-1 | GET `/archive/runs` · GET `/archive/runs/{id}` | AP · `archive.view` | metadata only | — |
| R-2 | POST `/archive/runs/{id}/backup` **IK** · `/verify` · `/restore-test` | AP · `archive.operate` | state-machine guarded | **OPS** `archive.*` |
| R-3 | POST `/archive/runs/{id}/retention/start` | AP · `archive.operate` | requires passed verification **and** restore test, same backup | **OPS** `archive.retention.started` |
| R-4 | POST `/archive/runs/{id}/deletion-requests` | AP · `archive.operate` | retention `expired` | **OPS** `archive.deletion.requested` |
| R-5 | POST `/archive/deletion-requests/{id}/approve` · `/execute` | AP · `archive.approve_deletion` · **RA** | Owner only; typed confirmation; scope hash | **OPS** `archive.deletion.approved/executed` |
| R-6 | GET `/me/archive/{yearId}/…` (read-only mirrors of lessons/notes/chats/files) | AP | historical membership + own/shared/class rules | `archive` read not audited except exports |

### 3.5 communication, schedule, notifications (Member 5)
| # | Method · Path | Auth / permission | Resource rule | Audit / notes |
|---|---|---|---|---|
| M-1 | GET `/conversations` | AP | derived membership | — |
| M-2 | POST `/conversations/private` body `{otherUserId}` | AP | both approved & members of the active year; find-or-create race-safe; not self | — |
| M-3 | GET `/conversations/{id}/messages?before=&limit=30` | AP | `can_access_conversation` (404 else) | — |
| M-4 | POST `/conversations/{id}/messages` body `SendMessageRequest` | AP | year active; attachments via `FilesPort`; idempotent via `clientMessageId` | emits `message.created` |
| M-5 | PATCH/DELETE `/messages/{id}` | AP · sender (D-017) | edit window; revisions stored | — |
| M-6 | DELETE `/messages/{id}/moderate` | AP · `chat.moderate` | class/subject only; 404 for private | `message.moderated_deleted` |
| M-7 | POST `/conversations/{id}/read` | AP | updates own cursor | — |
| S-1 | GET `/events?from=&to=` · GET `/events/{id}` | AP | visibility rules | — |
| S-2 | POST `/events` · PATCH `/events/{id}` · POST `/events/{id}/cancel` | AP · `events.manage` | year active | `event.cancelled` |
| S-3 | PUT `/events/{id}/rsvp` | AP | participant/visible | — |
| S-4 | GET/POST `/reminders` · DELETE `/reminders/{id}` | AP | own; target readable by caller | — |
| T-1 | GET `/notifications?cursor=` · GET `/notifications/unread-count` | AP | own | — |
| T-2 | POST `/notifications/read` body `{ids[]|all}` | AP | own only | — |
| T-3 | GET/PUT `/notification-preferences` | AP | own; email/push channels rejected until approved (D-024) | — |
| T-4 | POST `/announcements` | AP · `notifications.broadcast` | rate-limited | `announcement.sent` |

### 3.6 platform (Member 1)
| # | Method · Path | Auth | Notes |
|---|---|---|---|
| X-1 | GET `/health` | P | liveness only, no version/internal detail |
| X-2 | POST `/internal/jobs/run` | `Authorization: Bearer ${CRON_SECRET}` (constant-time compare) | processes due `background_jobs`; idempotent; also protected by platform deployment protection if available |
| X-3 | GET `/audit-events?…` | AP · `audit.view` | filters: actor, action, target, range |

## 4. Rules for adding or changing an endpoint
1. Proposal in `docs/proposals/` using §2; 2. Member 1 approves and updates this catalog; 3. Zod schema merged in `contracts/` first; 4. tests for allowed + denied matrix; 5. never expand a response with fields from another module's private data without a port call that re-authorizes.
