# DATABASE_SCHEMA.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/DATABASE_SCHEMA.md` · Git: `docs/architecture/DATABASE_SCHEMA.md`
> Version 0.1 · 2026-12-10 · **Design only. No executable migration is produced or approved here** (MR #12). SQL fragments are illustrative patterns, not files to run.

**Evidence basis.** No earlier draft SQL was supplied in either ZIP, so nothing was "reviewed for production-readiness"; this is a fresh design. Supabase project not inspected.

Legend: **[C]** confirmed · **[R]** recommendation · **[A]** assumption · **[D]** unresolved (see `OPEN_DECISIONS_REGISTER.md`).

---
## 1. Global conventions [R]
- **Schemas.** `public` = client-reachable tables (RLS on every one). `private` = `SECURITY DEFINER` helpers used by policies/triggers (not in the exposed API schema list). `ops` = named server-only functions; `EXECUTE` granted to `service_role` only. Every definer function: `SET search_path = ''`, fully-qualified names, minimal grants, explicit authorization check inside (REQ-061).
- **Keys.** `uuid` PKs (`gen_random_uuid()`); append-only logs may use `bigint generated always as identity`. UUIDs are identifiers, **not secrets** — every access is authorized (IDOR).
- **Time.** All instants `timestamptz` (UTC). Calendar dates `date`. Display zone policy: D-025.
- **Enums.** Native enums only for `app_role` and `account_status` (stable, security-critical). Everything else `text` + `CHECK` (easier to evolve). Rationale: ADR-002.
- **Audit columns.** `created_at`, `updated_at` (trigger-maintained), `created_by` where meaningful. Soft delete = `deleted_at` (+ `deleted_by`); hard delete only through reviewed ops functions.
- **Same-year integrity pattern.** Parents expose `UNIQUE (id, academic_year_id)`; children carry `academic_year_id` and use a **composite FK** `(parent_id, academic_year_id)`. The database then rejects cross-year references with no trigger (REQ-035, M3 "verify year/subject consistency").
- **Referential actions.** Default `ON DELETE RESTRICT` for anything with history. `CASCADE` only for pure dependents (e.g. `lesson_resources`). `SET NULL` only for optional pointers (`avatar_file_id`). `ON UPDATE NO ACTION` everywhere (PKs never change).
- **Grants.** Do not rely on Supabase default privileges: explicitly `REVOKE ALL` from `anon`/`authenticated`, then `GRANT` the minimum per table/column (verify project defaults — D-036). `anon` receives **no** table access.
- **RLS.** Enabled on every `public` table at creation (deny-all until policies exist). Policy detail: `RLS_POLICY_DESIGN.md`.
- **Service role bypasses RLS** → archive read-only, immutability, score bounds, one-Owner, retention rules are enforced by **constraints and triggers**, not only policies (ADR-017).
- **Table owner.** `M1` = Member 1 writes the DDL for *every* table (REQ-065). "Data owner" = module whose service writes rows.

## 2. Table inventory (46 tables)
| Group / migration | Tables | Data owner |
|---|---|---|
| Platform | `system_state`, `permission_catalog`, `admin_permission_grants`, `audit_events`, `idempotency_keys`, `background_jobs` | M1 |
| Identity & Classroom | `profiles`, `classroom`, `academic_years`, `academic_year_memberships`, `academic_year_member_snapshots`, `subjects`, `subject_enrollments` | M2 |
| Learning & Notes | `lessons`, `lesson_resources`, `assignments`, `submissions`, `submission_versions`, `submission_version_files`, `grades`, `grade_revisions`, `notes`, `note_shares` | M3 |
| Files, Drive, Archive | `drive_connections`, `folders`, `files`, `file_versions`, `drive_objects`, `file_permissions`, `upload_sessions`, `archive_runs`, `backup_runs`, `backup_verifications`, `restore_tests`, `archive_retention`, `deletion_approvals` | M4 (archive state transitions: M1 functions) |
| Communication & Schedule | `conversations`, `conversation_user_state`, `messages`, `message_revisions`, `message_attachments`, `events`, `event_participants`, `reminders`, `notifications`, `notification_preferences` | M5 |

**Deliberately not created:** `roles` table (enum instead), `user_roles` (role is one column), `sessions` (Supabase Auth owns them), `account_approval_history` (derived from `audit_events`), `schools`/`tenants`, `teachers`. Rationale: ADR-002/003/015.

---
## 3. Platform tables (Member 1)

#### `system_state` — singleton platform state
- Cols: `id smallint PK DEFAULT 1 CHECK (id = 1)`, `owner_bootstrapped_at timestamptz NULL`, `owner_bootstrapped_by uuid NULL → profiles`, `schema_release text NOT NULL`, `created_at`.
- Purpose: bootstrap flag + a row to `SELECT … FOR UPDATE` as the serialization lock for ownership operations.
- Writes: ops functions only. RLS: no client policy (deny). Retention: permanent.

#### `permission_catalog` — reference data, single source of permission keys
- Cols: `key text PK CHECK (key ~ '^[a-z_]+\.[a-z_]+$')`, `module text NN`, `description text NN`, `owner_only boolean NN DEFAULT false`, `senior_admin_default boolean NN DEFAULT false`, `delegable_to_admin boolean NN DEFAULT false`, `CHECK (NOT (owner_only AND (senior_admin_default OR delegable_to_admin)))`.
- Seed = the catalog in `PERMISSION_MATRIX.md` §3 (reference data, not user data). TypeScript `PERMISSION_KEYS` must equal these rows (CI contract test).
- RLS: SELECT for approved users with any admin role (UI display); no client writes.

#### `admin_permission_grants` — configurable Admin permissions (REQ-014)
- Cols: `id uuid PK`, `admin_user_id uuid NN → profiles RESTRICT`, `permission_key text NN → permission_catalog RESTRICT`, `granted_by uuid NN → profiles RESTRICT`, `granted_at timestamptz NN`, `revoked_at timestamptz NULL`, `revoked_by uuid NULL → profiles`, `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))`.
- Unique: partial `UNIQUE (admin_user_id, permission_key) WHERE revoked_at IS NULL`. Index `(admin_user_id) WHERE revoked_at IS NULL`.
- Bounded-authority rule (enforced in `ops.set_admin_permission`, not by client): grantee must currently be `admin`; key must be `delegable_to_admin AND NOT owner_only`; grantor must be Owner, or a Senior Admin who **themself holds** the key; grantor ≠ grantee.
- Trigger: when a user's role leaves `admin`, active grants are revoked in the same transaction (no dormant grants resurrect later).
- Writes: ops only. Audit: `admin.permission.granted/revoked`. RLS: SELECT own grants; SELECT all for `admins.manage_permissions`; no client DML.

#### `audit_events` — append-only security/admin log (single history source) [C]
- Cols: `id bigint identity PK`, `occurred_at timestamptz NN DEFAULT now()`, `actor_type text NN CHECK (actor_type IN ('user','system'))`, `actor_id uuid NULL → profiles RESTRICT`, `actor_role text NULL`, `action text NN` (dotted key, catalog in AUDIT doc), `target_type text NULL`, `target_id text NULL`, `academic_year_id uuid NULL → academic_years RESTRICT`, `outcome text NN CHECK (outcome IN ('success','denied','failed'))`, `reason text NULL`, `metadata jsonb NN DEFAULT '{}' CHECK (pg_column_size(metadata) < 8192)`, `request_id text NULL`, optional `prev_hash/row_hash bytea` (hash chain, D-034).
- `CHECK ((actor_type = 'user') = (actor_id IS NOT NULL))`.
- Indexes: `(occurred_at DESC)`, `(actor_id, occurred_at DESC)`, `(target_type, target_id, occurred_at DESC)`, `(action, occurred_at DESC)`.
- Append-only: `REVOKE UPDATE, DELETE, TRUNCATE` from every role incl. `service_role`; `BEFORE UPDATE OR DELETE` trigger raises. Only `private.record_audit()` inserts (called by ops functions/triggers in the **same transaction** as the change, so the audit row and the change commit together). Retention: ADR/AUDIT doc.
- RLS: SELECT only with `audit.view`; no client INSERT/UPDATE/DELETE policy.

#### `idempotency_keys` — replay protection for non-natural-key POSTs
- Cols: `id uuid PK`, `actor_id uuid NN → profiles`, `scope text NN` (route id), `key text NN`, `request_hash bytea NN`, `response_status int NULL`, `response_body jsonb NULL` (never contains private bodies — store resource id only), `created_at`, `expires_at timestamptz NN`.
- Unique `(actor_id, scope, key)`. Index `(expires_at)` for cleanup. Writes: server only. RLS: deny all client access.

#### `background_jobs` — idempotent job ledger [D-004]
- Cols: `id uuid PK`, `job_type text NN`, `dedupe_key text NN`, `payload jsonb NN` (ids only), `state text NN CHECK (state IN ('queued','running','succeeded','failed','dead'))`, `run_at timestamptz NN`, `attempts int NN DEFAULT 0`, `max_attempts int NN DEFAULT 5`, `locked_until timestamptz NULL`, `last_error text NULL` (sanitized), `created_at`, `finished_at`.
- Unique `(job_type, dedupe_key)` → a duplicate enqueue is a no-op. Claim pattern: `SELECT … FOR UPDATE SKIP LOCKED` ordered by `run_at` where `state='queued' AND run_at <= now()`. Index `(state, run_at)`.
- Writes: server only. RLS: deny all client access.

---
## 4. Identity & Classroom tables (data owner Member 2)

#### `profiles` — one row per auth user; role and status live here [C][R]
- Cols: `id uuid PK → auth.users(id) ON DELETE RESTRICT`, `display_name text NN CHECK (char_length BETWEEN 1 AND 80)`, `preferred_locale text NN DEFAULT 'en' CHECK (IN ('en','my'))`, `theme_preference text NN DEFAULT 'system' CHECK (IN ('light','dark','system'))`, `avatar_file_id uuid NULL → files SET NULL` (FK added after `files` exists), **`role app_role NN DEFAULT 'member'`**, **`account_status account_status NN DEFAULT 'pending'`**, `status_reason text NULL`, `status_changed_at timestamptz`, `status_changed_by uuid NULL → profiles`, `approved_at timestamptz NULL`, `approved_by uuid NULL → profiles`, `created_at`, `updated_at`, `anonymized_at timestamptz NULL`.
- Email is **not** duplicated (authoritative in `auth.users`) — one source of truth. Admin-visible email lookups go through a permitted server function.
- **Owner invariants:** (a) partial unique index on a constant `WHERE role = 'owner'` ⇒ at most one Owner, race-safe; (b) `DEFERRABLE INITIALLY DEFERRED` constraint trigger ⇒ once `system_state.owner_bootstrapped_at` is set, exactly one Owner with `account_status='approved'` must exist at commit; (c) guard trigger rejects any change to `role`/`account_status`/`approved_*` unless executed by the function-owner role inside an `ops.*` function, and rejects any change that would make the Owner non-`approved`, anonymized, or deleted.
- Column privileges: `authenticated` may `UPDATE` only `display_name`, `preferred_locale`, `theme_preference`, `avatar_file_id`. `role`, `account_status`, `*_by`, `*_at` are never client-writable.
- Registration: `AFTER INSERT ON auth.users` (definer, fixed `search_path`) inserts `role='member', account_status='pending'`, **ignoring** `raw_user_meta_data` entirely (mass-assignment guard). Failure of this trigger blocks signup → covered by a test.
- Indexes: `(account_status)`, `(role)`, `(lower(display_name))`.
- RLS: own row SELECT (all account states, for onboarding pages); others' SELECT for approved users limited to non-sensitive columns through a **view/function** (member directory) — never the raw table [D-026 on directory fields]; UPDATE own safe columns only; no INSERT/DELETE policy.
- Retention: never hard-deleted while referenced; anonymization policy D-029.

#### `classroom` — singleton classroom settings
- Cols: `id smallint PK DEFAULT 1 CHECK (id = 1)`, `name text NN`, `description text`, `default_timezone text NN` (IANA, proposal `Asia/Yangon`, D-025), `default_locale text NN CHECK (IN ('en','my'))`, `created_at`, `updated_at`.
- The `CHECK (id=1)` makes a second classroom impossible (REQ-001). RLS: SELECT approved; UPDATE `classroom.manage`; no INSERT/DELETE for clients.

#### `academic_years`
- Cols: `id uuid PK`, `label text NN UNIQUE`, `starts_on date NN`, `ends_on date NN`, `status text NN DEFAULT 'planned' CHECK (IN ('planned','active','archived'))`, `activated_at`, `archived_at timestamptz NULL`, `archived_by uuid NULL → profiles`, `created_by`, `created_at`, `updated_at`.
- Constraints: `CHECK (ends_on > starts_on)`; `UNIQUE (id)` also serves as FK target; partial unique `(status) WHERE status = 'active'` ⇒ one active year (REQ-040); `EXCLUDE USING gist (daterange(starts_on, ends_on, '[]') WITH &&)` (needs `btree_gist`) ⇒ no overlapping years; `CHECK ((status='archived') = (archived_at IS NOT NULL))`.
- Transition rules (trigger + `ops`): `planned→active`, `active→archived` only; `archived` is terminal and **freezes** all year-scoped writes (ADR-016); `active→archived` is Owner-only [D-023] and atomically (1) writes `academic_year_member_snapshots`, (2) creates an `archive_runs` row, (3) audits. Semantics of "close vs archive": D-023.
- RLS: SELECT approved users; INSERT/UPDATE only via `ops` (`years.manage`).

#### `academic_year_memberships` — membership history (REQ-041)
- Cols: `id uuid PK`, `academic_year_id uuid NN → academic_years RESTRICT`, `user_id uuid NN → profiles RESTRICT`, `joined_at timestamptz NN DEFAULT now()`, `ended_at timestamptz NULL`, `ended_reason text NULL`, `added_by uuid NN → profiles`, `ended_by uuid NULL`.
- Constraints: `CHECK (ended_at IS NULL OR ended_at > joined_at)`; `EXCLUDE USING gist (academic_year_id WITH =, user_id WITH =, tstzrange(joined_at, COALESCE(ended_at,'infinity')) WITH &&)` ⇒ no overlapping intervals for the same user+year (leave and rejoin allowed, double-active impossible); `UNIQUE (id, academic_year_id, user_id)` as composite FK target.
- Rows are **never deleted**; leaving = set `ended_at`. Membership requires `account_status='approved'` at insert time (trigger) — approval ≠ membership (REQ-041).
- Indexes: `(user_id, academic_year_id)`, `(academic_year_id) WHERE ended_at IS NULL`.
- RLS: SELECT own rows; SELECT all with `memberships.manage`; writes via `ops` only.

#### `academic_year_member_snapshots` — authorization snapshot at archive time (REQ-043)
- Cols: `academic_year_id → academic_years`, `user_id → profiles`, `role app_role NN`, `account_status account_status NN`, `was_member boolean NN`, `permissions text[] NN`, `captured_at timestamptz NN`; `PK (academic_year_id, user_id)`.
- Insert-only inside the archive transition; immutable (UPDATE/DELETE blocked). Use: evidence of who could access what at archive time and data for restore verification. Archive *eligibility* check = historical membership row + **currently** `approved` account (see RLS doc §4).
- RLS: SELECT own row; SELECT all with `archive.view`.

#### `subjects` — per-year subjects [D-020]
- Cols: `id uuid PK`, `academic_year_id uuid NN → academic_years RESTRICT`, `name text NN`, `code text NULL`, `description text`, `is_active boolean NN DEFAULT true`, `created_by`, timestamps.
- Unique `(id, academic_year_id)` (composite-FK target), `(academic_year_id, lower(name))`. Index `(academic_year_id)`.
- Writes: `subjects.manage`; blocked when year archived (trigger).

#### `subject_enrollments` — who belongs to a subject group [D-021]
- Cols: `id uuid PK`, `academic_year_id`, `subject_id`, `membership_id`, `user_id`, `created_at`, `created_by`, `ended_at NULL`.
- FKs: `(subject_id, academic_year_id) → subjects(id, academic_year_id)`; `(membership_id, academic_year_id, user_id) → academic_year_memberships(id, academic_year_id, user_id)` ⇒ user, year, membership and subject are guaranteed consistent by the database.
- Unique partial `(subject_id, user_id) WHERE ended_at IS NULL`.
- RLS: SELECT own + `enrollments.manage`; writes via `ops`/service with permission.

---
## 5. Learning & Notes tables (data owner Member 3)

#### `lessons`
- Cols: `id`, `academic_year_id`, `subject_id`, `title text NN`, `body text`, `status text NN DEFAULT 'draft' CHECK (IN ('draft','published'))`, `published_at`, `created_by → profiles`, `updated_by`, timestamps, `deleted_at`.
- FK `(subject_id, academic_year_id) → subjects(id, academic_year_id)`. Indexes `(academic_year_id, subject_id, status)`, `(created_by)`. `CHECK ((status='published') = (published_at IS NOT NULL))`.
- Visibility: published → enrolled/eligible members; draft → authors + `lessons.manage`. Year-archived ⇒ read-only.

#### `lesson_resources`
- Cols: `id`, `lesson_id → lessons ON DELETE CASCADE`, `kind text CHECK (IN ('file','url'))`, `file_id uuid NULL → files RESTRICT`, `url text NULL CHECK (url ~ '^https://')`, `title`, `position int`; `CHECK ((kind='file' AND file_id IS NOT NULL AND url IS NULL) OR (kind='url' AND url IS NOT NULL AND file_id IS NULL))`. Index `(lesson_id, position)`.

#### `assignments`
- Cols: `id`, `academic_year_id`, `subject_id`, `lesson_id NULL`, `title`, `instructions`, `due_at timestamptz NULL`, `max_score numeric(7,2) NN CHECK (max_score > 0)`, `status text NN DEFAULT 'draft' CHECK (IN ('draft','published','closed'))`, `late_policy text NN DEFAULT 'allow_flagged' CHECK (IN ('block','allow_flagged'))` [D-014], `published_at`, `closed_at`, `created_by`, timestamps, `deleted_at`. `UNIQUE (id, academic_year_id)`.
- FK composite to `subjects`; optional `(lesson_id, academic_year_id)`→`lessons` requires `UNIQUE (id, academic_year_id)` on lessons (add).
- Trigger: `max_score` is immutable once any submission version exists (protects stored grades).

#### `submissions` — one per student per assignment (REQ-037)
- Cols: `id`, `assignment_id`, `academic_year_id`, `student_id → profiles RESTRICT`, `created_at`.
- `UNIQUE (assignment_id, student_id)`; `UNIQUE (id, assignment_id)`; FK `(assignment_id, academic_year_id) → assignments(id, academic_year_id)`.
- Insert rule: `student_id = auth.uid()` (policy) ⇒ submit only for self.

#### `submission_versions` — immutable (REQ-037)
- Cols: `id`, `submission_id → submissions RESTRICT`, `version_no int NN CHECK (>=1)`, `body text`, `submitted_at timestamptz NN DEFAULT now()`, `is_late boolean NN`, `submitted_by → profiles`.
- `UNIQUE (submission_id, version_no)`; `UNIQUE (id, submission_id)`. `version_no` assigned in a function under a row lock on `submissions` ⇒ gapless and race-safe.
- Immutable: no UPDATE/DELETE grants + trigger raising on UPDATE/DELETE. Closed assignment or archived year ⇒ INSERT rejected by trigger. Deadlines: `is_late` computed server-side/trigger from `assignments.due_at`; `block` policy rejects.

#### `submission_version_files`
- Cols: `submission_version_id → submission_versions RESTRICT`, `file_id → files RESTRICT`, `position`; `PK (submission_version_id, file_id)`. Immutable like its parent.

#### `grades` — one current grade per submission version [D-015]
- Cols: `id`, `submission_id`, `submission_version_id`, `score numeric(7,2) NN CHECK (score >= 0)`, `max_score_snapshot numeric(7,2) NN`, `feedback text`, `released_at timestamptz NULL`, `graded_by → profiles NN`, `graded_at`, `revision_no int NN DEFAULT 1`.
- FK **composite** `(submission_version_id, submission_id) → submission_versions(id, submission_id)` ⇒ a grade can only reference a version of the correct submission. `UNIQUE (submission_version_id)`. `CHECK (score <= max_score_snapshot)`; trigger sets `max_score_snapshot` from the assignment (never client-provided).
- Visibility: student sees own grade only when `released_at IS NOT NULL`; graders (`grades.manage`) see all.
- Writes: server function; each change inserts a `grade_revisions` row **in the same transaction**; audit `learning.grade.changed`.

#### `grade_revisions` — append-only
- Cols: `id`, `grade_id → grades RESTRICT`, `revision_no`, `score`, `feedback`, `changed_by`, `changed_at`, `reason text NULL`. `UNIQUE (grade_id, revision_no)`. Immutable. RLS mirrors `grades`.

#### `notes` [D-016]
- Cols: `id`, `owner_id → profiles RESTRICT`, `academic_year_id → academic_years`, `subject_id NULL` (composite FK, nullable), `title`, `body`, `visibility text NN DEFAULT 'private' CHECK (IN ('private','shared','class'))`, timestamps, `deleted_at`.
- Indexes `(owner_id, academic_year_id)`, `(academic_year_id) WHERE visibility='class'`.
- Access: owner always; `shared` ⇒ rows in `note_shares`; `class` ⇒ read-only for approved members of that year. **No admin/Owner clause** (REQ-033).

#### `note_shares`
- Cols: `note_id → notes CASCADE`, `shared_with_user_id → profiles RESTRICT`, `access text NN DEFAULT 'read' CHECK (access = 'read')` (edit-sharing deferred, D-016), `granted_at`, `PK (note_id, shared_with_user_id)`, `CHECK`: share target ≠ owner (trigger). Trigger: `visibility` must be `shared` for shares to be effective (policy checks both).

---
## 6. Files, Drive, Archive tables (data owner Member 4)

#### `drive_connections` — server-only
- Cols: `id`, `provider text CHECK (='google_drive')`, `account_label text`, `root_folder_drive_id text NN`, `scopes text[] NN`, `refresh_token_ciphertext bytea NN`, `key_id text NN` (envelope-encryption key version), `status text CHECK (IN ('active','revoked','error'))`, `connected_by → profiles`, `connected_at`, `revoked_at`.
- Partial unique `(provider) WHERE status='active'` ⇒ one active connection. **RLS enabled with no policy + all privileges revoked from client roles.** Only `ops.*`/server reads it. Storage model alternatives: D-002.

#### `folders` — logical hierarchy (Drive layout is separate, ADR-012)
- Cols: `id`, `parent_id uuid NULL → folders RESTRICT`, `academic_year_id NULL → academic_years`, `owner_id → profiles`, `name text NN CHECK (1..255, no '/')`, `visibility text NN CHECK (IN ('private','shared','class','admin_only'))`, `inherit_permissions boolean NN DEFAULT true`, `created_at`, `deleted_at`.
- Unique `(COALESCE(parent_id,'00000000-…'), academic_year_id, lower(name)) WHERE deleted_at IS NULL`. Cycle/depth trigger (reject if `parent_id` is a descendant or depth > 10). Parent must share year/owner rules (trigger).

#### `files` — logical file record (client-visible metadata only)
- Cols: `id`, `owner_id → profiles RESTRICT`, `folder_id NULL → folders`, `academic_year_id NULL → academic_years` (NULL = year-independent e.g. avatar), `purpose text NN CHECK (IN ('avatar','library','lesson_resource','submission','note_attachment','message_attachment'))`, `display_name text NN`, `visibility text NN DEFAULT 'private' CHECK (IN ('private','shared','class','admin_only'))`, `upload_state text NN CHECK (IN ('pending','uploading','verifying','complete','failed','quarantined'))`, `created_at`, `updated_at`, `deleted_at`, `deleted_by`.
- Indexes `(owner_id)`, `(folder_id)`, `(academic_year_id, purpose)`. Only `complete` files are ever served.
- **Drive identifiers are not in this table** (REQ-051).

#### `file_versions` [D-018]
- Cols: `id`, `file_id → files RESTRICT`, `version_no int NN`, `mime_type text NN`, `size_bytes bigint NN CHECK (>= 0)`, `sha256 bytea NULL`, `upload_state` as above, `created_by`, `created_at`. `UNIQUE (file_id, version_no)`.
- "Current version" = highest `version_no` with `upload_state='complete'` (query/view; no circular FK).

#### `drive_objects` — **server-only** Drive references
- Cols: `file_version_id PK → file_versions RESTRICT`, `drive_connection_id → drive_connections`, `drive_file_id text NN`, `drive_md5 text`, `drive_size bigint`, `drive_modified_at timestamptz`, `verified_at timestamptz`. Unique `(drive_connection_id, drive_file_id)`.
- Client roles: **no privileges, no policy**. Used by download/backup code via service role.

#### `file_permissions` — explicit shares [D-019]
- Cols: `id`, `file_id NULL → files CASCADE`, `folder_id NULL → folders CASCADE`, `grantee_user_id → profiles`, `access text NN CHECK (IN ('read','write'))`, `granted_by`, `granted_at`, `expires_at NULL`, `revoked_at NULL`. `CHECK (num_nonnulls(file_id, folder_id) = 1)`. Partial unique active `(file_id|folder_id, grantee_user_id)`.
- Inheritance and override semantics: D-019.

#### `upload_sessions` — server-only (resumable upload tracking)
- Cols: `id`, `file_version_id`, `created_by`, `session_uri_ciphertext bytea NN`, `key_id`, `expected_size bigint`, `expected_mime text`, `state text CHECK (IN ('open','completed','cancelled','expired','failed'))`, `expires_at timestamptz NN`, `created_at`. Index `(state, expires_at)` for cleanup job. No client privileges.

#### `archive_runs`
- Cols: `id`, `academic_year_id → academic_years RESTRICT`, `state text NN CHECK (IN ('frozen','backing_up','verifying','restore_testing','retention_pending','retention_running','retention_expired','deletion_approved','deleted','failed'))`, `initiated_by → profiles`, `created_at`, `state_changed_at`, `failure_reason text`.
- Partial unique `(academic_year_id) WHERE state NOT IN ('failed','deleted')` ⇒ one live archive run per year. State changes only through `ops.*` (validated transition table). Audit every transition.

#### `backup_runs`
- Cols: `id`, `archive_run_id → archive_runs RESTRICT`, `kind text CHECK (IN ('database','drive'))`, `state text CHECK (IN ('running','completed','failed'))`, `started_at`, `finished_at`, `manifest_sha256 bytea`, `row_counts jsonb`, `file_count int`, `total_bytes bigint`, `location_ref text` (opaque; server-only column privilege), `error text`.
- `UNIQUE (id, archive_run_id)`. **A "complete backup" = one `completed` `database` run + one `completed` `drive` run for the same archive run** [D-009 on destination].

#### `backup_verifications`
- Cols: `id`, `backup_run_id`, `archive_run_id` (composite FK `(backup_run_id, archive_run_id)`), `state text CHECK (IN ('passed','failed'))`, `checks jsonb NN` (row-count match, per-file checksum match, manifest hash, completeness), `verified_at`, `verified_by NULL`. Immutable.

#### `restore_tests`
- Cols: `id`, `backup_run_id`, `archive_run_id` (composite FK), `state text CHECK (IN ('passed','failed'))`, `target text` (e.g. scratch DB/project), `evidence jsonb NN`, `evidence_sha256 bytea NN`, `tested_at`, `tested_by`. Immutable.

#### `archive_retention` — the 2-month clock (REQ-044/045)
- Cols: `archive_run_id PK → archive_runs`, `verification_id NN`, `restore_test_id NN`, `started_at timestamptz NN`, `expires_at timestamptz NN`, `state text CHECK (IN ('running','expired','held','closed'))`.
- Created **only** by `ops.start_retention(archive_run_id)`, which verifies that a `passed` verification **and** a `passed` restore test exist for the **same** `backup_run_id` (both backup kinds complete) and sets `started_at = greatest(verified_at, tested_at)`. Triggers re-check this (defense in depth); a `failed` result can never be referenced. `expires_at = (started_at AT TIME ZONE 'UTC') + interval '2 months'` computed in the function (a generated column is not allowed: `timestamptz + interval` is not immutable). `CHECK (expires_at > started_at)`. No automatic transition to deletion; `expired` only means *eligible to request approval* (REQ-046).

#### `deletion_approvals` (REQ-046)
- Cols: `id`, `archive_run_id`, `requested_by`, `requested_at`, `manifest_sha256 bytea NN` (exact scope to be deleted), `state text CHECK (IN ('requested','approved','executed','cancelled','expired'))`, `approved_by NULL → profiles`, `approved_at NULL`, `approval_evidence jsonb NULL` (re-auth timestamp, typed confirmation hash, request id), `approval_valid_until NULL`, `executed_at NULL`, `executed_by NULL`.
- Trigger: `approved_by` must be the current Owner; `approved_at` must be ≥ `archive_retention.expires_at`; `executed_at` requires `state='approved'` and `now() <= approval_valid_until`. `ops.execute_deletion` re-verifies verification+restore still `passed`, scope hash unchanged, fresh re-auth; **no scheduler path calls it**. Two-step (tombstone then purge) option: D-010.

---
## 7. Communication & Schedule tables (data owner Member 5)

#### `conversations`
- Cols: `id`, `type text NN CHECK (IN ('class','subject','private'))`, `academic_year_id NN → academic_years RESTRICT`, `subject_id NULL`, `user_low uuid NULL → profiles`, `user_high uuid NULL → profiles`, `created_at`.
- Shape checks: `class` ⇒ `subject_id`,`user_low`,`user_high` all NULL; `subject` ⇒ `subject_id NOT NULL`, users NULL; `private` ⇒ users NOT NULL, `user_low < user_high`, `subject_id` NULL. Composite FK `(subject_id, academic_year_id) → subjects`.
- Uniqueness (race-safe, REQ-032): partial unique `(academic_year_id) WHERE type='class'`; `(subject_id) WHERE type='subject'`; `(academic_year_id, user_low, user_high) WHERE type='private'`. Private creation = `INSERT … ON CONFLICT DO NOTHING` then select. Private conversations are per academic year [D-022].
- **No participants table for class/subject** — access derives from year membership/enrollment (one source of truth, ADR-009).
- Index `(academic_year_id, type)`, `(user_low)`, `(user_high)`.

#### `conversation_user_state` — per-user cursor only
- Cols: `conversation_id → conversations CASCADE`, `user_id → profiles`, `last_read_message_id uuid NULL`, `last_read_at`, `muted boolean NN DEFAULT false`, `PK (conversation_id, user_id)`. RLS: own rows only.

#### `messages`
- Cols: `id uuid PK`, `conversation_id → conversations RESTRICT`, `sender_id → profiles RESTRICT`, `body text NN CHECK (char_length(body) BETWEEN 1 AND 4000)` (tombstone keeps `''`? → use `deleted_at` + body replaced by `'[deleted]'` per D-017), `client_message_id uuid NN`, `created_at timestamptz NN`, `edited_at NULL`, `deleted_at NULL`, `deleted_by NULL`.
- `UNIQUE (conversation_id, sender_id, client_message_id)` (idempotent send). Index `(conversation_id, created_at DESC, id DESC)` — keyset pagination: first page = latest 30; older pages use `(created_at,id) < cursor`.
- Insert policy: sender = `auth.uid()` AND can access conversation AND year active. Edit/delete policy: D-017.

#### `message_revisions` — edit history, **no client access**
- Cols: `message_id → messages`, `revision_no`, `body`, `edited_at`; `PK (message_id, revision_no)`; append-only. RLS: deny all client reads (private-chat privacy, REQ-033); kept for archive/backup integrity only.

#### `message_attachments`
- Cols: `message_id → messages CASCADE`, `file_id → files RESTRICT`, `position`, `PK (message_id, file_id)`. Attachment must be owned by the sender and `purpose='message_attachment'` (trigger). File readability derives from conversation access via the file-access function (RLS doc §5).

#### `events`
- Cols: `id`, `academic_year_id`, `subject_id NULL` (composite FK), `title`, `description`, `starts_at timestamptz NN`, `ends_at timestamptz NN CHECK (ends_at >= starts_at)`, `all_day boolean NN DEFAULT false`, `visibility text NN CHECK (IN ('class','subject','invited'))`, `created_by`, timestamps, `cancelled_at`. No recurrence in v1 [D-027]. Index `(academic_year_id, starts_at)`.

#### `event_participants`
- Cols: `event_id → events CASCADE`, `user_id → profiles`, `rsvp text NULL CHECK (IN ('yes','no','maybe'))`, `added_by`, `PK (event_id, user_id)`. Used for `invited` visibility and RSVP.

#### `reminders`
- Cols: `id`, `user_id → profiles`, `event_id NULL → events CASCADE`, `assignment_id NULL → assignments CASCADE`, `remind_at timestamptz NN`, `state text NN CHECK (IN ('scheduled','sent','cancelled'))`, `dedupe_key text NN`, `created_at`. `CHECK (num_nonnulls(event_id, assignment_id) = 1)`; `UNIQUE (user_id, dedupe_key)`. Index `(state, remind_at)`. Processing via `background_jobs` (idempotent, D-004).

#### `notifications` [D-024]
- Cols: `id`, `recipient_id → profiles RESTRICT`, `type text NN` (catalog in `SHARED_CONTRACTS.md`), `entity_type text`, `entity_id uuid`, `payload jsonb NN DEFAULT '{}'` (ids/labels only; **never message bodies, note text, or private content**, `CHECK (pg_column_size(payload) < 2048)`), `dedupe_key text NN`, `created_at`, `read_at NULL`, `expires_at NULL`.
- `UNIQUE (recipient_id, dedupe_key)` ⇒ generation is idempotent. Index `(recipient_id, read_at, created_at DESC)`. RLS: recipient reads/updates `read_at` only; inserts via server/jobs.

#### `notification_preferences`
- Cols: `user_id → profiles`, `channel text CHECK (IN ('in_app','email','push'))`, `category text NN`, `enabled boolean NN`, `PK (user_id, channel, category)`. **Only `in_app` rows are meaningful until email/push are approved** (D-024). RLS: own rows.

---
## 8. Server-only operations (named functions in `ops`) [R]
| Function | Caller authority checked **inside** the function | Audit action |
|---|---|---|
| `ops.bootstrap_owner(p_user)` | one-time; `system_state.owner_bootstrapped_at IS NULL`; user exists, email confirmed; runs under the operator's DB role, not a web request | `ownership.bootstrapped` |
| `ops.transfer_ownership(p_actor, p_new_owner)` | actor is current Owner; target is `approved` `senior_admin`; fresh re-auth proof; locks `system_state`; demotes then promotes in one transaction | `ownership.transferred` |
| `ops.set_account_status(p_actor, p_user, p_to, p_reason)` | rank rule, permission, legal transition table, Owner protected, no self-action | `account.<approved|rejected|suspended|reactivated|disabled>` |
| `ops.change_role(p_actor, p_user, p_to)` | Owner-only for `senior_admin`; Owner/Senior Admin (permission) for `admin`↔`member`; never to/from `owner` | `role.changed` |
| `ops.set_admin_permission(p_actor, p_admin, p_key, p_grant)` | bounded-authority rule (§3 `admin_permission_grants`) | `admin.permission.granted/revoked` |
| `ops.activate_year`, `ops.archive_year` | `years.manage` / Owner; transition table; snapshot + archive run created atomically | `year.activated`, `year.archived` |
| `ops.start_retention`, `ops.record_backup`, `ops.record_verification`, `ops.record_restore_test` | `archive.operate`; invariants above | `archive.*` |
| `ops.request_deletion`, `ops.approve_deletion`, `ops.execute_deletion` | request: `archive.operate`; approve/execute: Owner + fresh re-auth | `archive.deletion.*` |
| `ops.record_audit` (private) | callable only from other definer functions/triggers | — |

## 9. Triggers and database functions summary [R]
| Trigger / function | Table(s) | Purpose |
|---|---|---|
| `handle_new_user` (definer) | `auth.users` | create `pending` member profile |
| `profiles_guard` | `profiles` | block direct role/status edits; protect Owner |
| `profiles_one_owner_check` (deferred constraint trigger) | `profiles` | exactly one approved Owner after bootstrap |
| `touch_updated_at` | most tables | maintain `updated_at` |
| `block_if_year_archived` | every year-scoped table | read-only archive for **all** roles incl. service role (ADR-016) |
| `immutable_row` | `submission_versions`, `submission_version_files`, `grade_revisions`, `audit_events`, `message_revisions`, `backup_verifications`, `restore_tests`, `academic_year_member_snapshots` | reject UPDATE/DELETE |
| `grades_validate_score` | `grades` | set `max_score_snapshot`, enforce bounds, write revision |
| `assignment_max_score_lock` | `assignments` | freeze `max_score` after first submission |
| `folders_no_cycle` | `folders` | cycle + depth guard |
| `membership_requires_approved` | `academic_year_memberships` | approval ≠ membership but membership needs approval |
| `admin_grants_on_role_change` | `profiles` | revoke grants when leaving `admin` |
| `retention_guard`, `deletion_guard` | `archive_retention`, `deletion_approvals` | clock/approval invariants |
| `message_attachment_guard` | `message_attachments` | sender owns file, purpose matches |

## 10. Migration dependency plan [R] (Member 1 owns; none executed)
```mermaid
flowchart TD
  m1[0001 extensions + schemas + revoke defaults] --> m2[0002 enums app_role/account_status]
  m2 --> m3[0003 profiles + auth.users trigger + guards]
  m3 --> m4[0004 audit_events + record_audit]
  m4 --> m5[0005 system_state + bootstrap/transfer ops + one-owner triggers]
  m5 --> m6[0006 permission_catalog + grants + role/status/permission ops]
  m4 --> m7[0007 idempotency_keys + background_jobs]
  m6 --> m8[0008 classroom, years, memberships, snapshots, subjects, enrollments + year-freeze fn]
  m8 --> m9[0009 files core + drive refs + profiles.avatar FK]
  m8 --> m10[0010 learning + notes]
  m9 --> m10
  m8 --> m11[0011 communication]
  m9 --> m11
  m8 --> m12[0012 schedule + notifications]
  m10 --> m12
  m9 --> m13[0013 archive/backup/retention/deletion + ops]
  m8 --> m13
  m10 --> m14[0014 cross-module access functions: can_read_file etc.]
  m11 --> m14
  m14 --> m15[0015 policy completion + grant audit]
  m11 --> m16[0016 realtime authorization + broadcast triggers]
  m7 --> m17[0017 scheduler objects per D-004]
```
Rules: every migration enables RLS on its tables at creation (deny-all until policies); **migration `0015` must fail CI if any `public` table lacks RLS or any policy-less table is not intentionally server-only**; each file lists preconditions, row-count impact, verification queries, forward-recovery (MR #13); reproducible from an empty DB (MR #4). Dev seed data lives in `supabase/seed`, never in migrations. Owner bootstrap is a **runbook step**, not a migration (no identity in Git).

## 11. Duplicate-source review [R]
| Fact | Single source | Not duplicated in |
|---|---|---|
| Role | `profiles.role` | no `user_roles`, no JWT custom claim trusted |
| Account status | `profiles.account_status` | no separate status table |
| Credentials/sessions/email | `auth.users` | not copied to `profiles` |
| Approval/role history | `audit_events` | no history table |
| Permission keys | `permission_catalog` | TS constants verified by CI parity test |
| Class/subject chat membership | year membership + enrollment | no participant rows |
| Drive IDs | `drive_objects` | not in `files`/API |
| Current file version | max `version_no` | no pointer column |
| Retention start | `archive_retention` | not on `academic_years`/`archive_runs` |

## 12. Data retention and deletion behavior (summary; full text in `AUDIT_AND_RETENTION_POLICY.md`)
Year-scoped content: kept while active; frozen at archive; backup → verify → restore test → 2-month retention → Owner-approved deletion. Soft-deleted rows: recoverable until the year's deletion approval executes. Audit rows: outlive deleted content. Accounts: D-029.

## 13. Confirmed vs recommended vs open (this document)
- **Confirmed:** roles/statuses, one Owner, one classroom, one active year, one submission/version immutability, grade-to-version, score bounds, notes privacy, chat types, retention lifecycle, Drive IDs not exposed, RLS on every table, audit of sensitive actions.
- **Recommended:** everything else here (table shapes, composite-FK integrity, ops functions, partial unique/exclusion constraints).
- **Open:** D-001…D-036 in the register; blocking ones are listed in `OWNER_APPROVAL_CHECKLIST.md`.
