# ERD.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/ERD.md` · Git: `docs/architecture/ERD.md`
> Version 0.1 · 2026-12-10 · Mermaid `erDiagram` blocks. **Not rendered/validated in the authoring environment** — paste each block into a Mermaid preview (e.g. GitHub renders it) before approval.

Cardinality notation: `||--o{` one-to-many (FK on the "many" side) · `||--o|` one-to-zero-or-one · `}o--o{` many-to-many via join table. One classroom only: `classroom` is a singleton (`CHECK id = 1`) and is **not** a parent of other tables (no tenant key anywhere).

## 1. Identity, classroom, permissions, audit
```mermaid
erDiagram
  AUTH_USERS ||--|| profiles : "id (1:1, RESTRICT)"
  profiles ||--o{ admin_permission_grants : "admin_user_id"
  permission_catalog ||--o{ admin_permission_grants : "permission_key"
  profiles ||--o{ audit_events : "actor_id (nullable: system)"
  academic_years ||--o{ academic_year_memberships : "academic_year_id"
  profiles ||--o{ academic_year_memberships : "user_id"
  academic_years ||--o{ academic_year_member_snapshots : "academic_year_id"
  profiles ||--o{ academic_year_member_snapshots : "user_id"
  academic_years ||--o{ subjects : "academic_year_id"
  subjects ||--o{ subject_enrollments : "(subject_id, academic_year_id)"
  academic_year_memberships ||--o{ subject_enrollments : "(membership_id, year, user)"
  system_state ||--o| profiles : "owner_bootstrapped_by"
```
- `classroom` and `system_state` are standalone singletons; `idempotency_keys.actor_id → profiles`; `background_jobs` has no FK (ids in payload).
- Exactly-one-Owner is **not** a relationship: partial unique index + deferred constraint trigger on `profiles` (see schema §4).

## 2. Learning and notes
```mermaid
erDiagram
  subjects ||--o{ lessons : "(subject_id, academic_year_id)"
  lessons ||--o{ lesson_resources : "lesson_id CASCADE"
  files ||--o{ lesson_resources : "file_id (nullable)"
  subjects ||--o{ assignments : "(subject_id, academic_year_id)"
  lessons ||--o{ assignments : "(lesson_id, year) nullable"
  assignments ||--o{ submissions : "(assignment_id, year)"
  profiles ||--o{ submissions : "student_id"
  submissions ||--o{ submission_versions : "submission_id"
  submission_versions ||--o{ submission_version_files : "version_id"
  files ||--o{ submission_version_files : "file_id"
  submission_versions ||--o| grades : "(version_id, submission_id) UNIQUE"
  grades ||--o{ grade_revisions : "grade_id"
  profiles ||--o{ notes : "owner_id"
  academic_years ||--o{ notes : "academic_year_id"
  notes ||--o{ note_shares : "note_id CASCADE"
  profiles ||--o{ note_shares : "shared_with_user_id"
```

## 3. Files, Drive, archive/backup lifecycle
```mermaid
erDiagram
  profiles ||--o{ files : "owner_id"
  folders ||--o{ files : "folder_id (nullable)"
  folders ||--o{ folders : "parent_id (self, cycle-guarded)"
  academic_years ||--o{ files : "academic_year_id (nullable)"
  files ||--o{ file_versions : "file_id"
  file_versions ||--|| drive_objects : "file_version_id (server-only)"
  drive_connections ||--o{ drive_objects : "drive_connection_id"
  file_versions ||--o{ upload_sessions : "file_version_id (server-only)"
  files ||--o{ file_permissions : "file_id (xor folder_id)"
  folders ||--o{ file_permissions : "folder_id"
  profiles ||--o{ file_permissions : "grantee_user_id"
  files ||--o| profiles : "avatar_file_id (SET NULL)"
  academic_years ||--o{ archive_runs : "academic_year_id"
  archive_runs ||--o{ backup_runs : "archive_run_id"
  backup_runs ||--o{ backup_verifications : "(backup_run_id, archive_run_id)"
  backup_runs ||--o{ restore_tests : "(backup_run_id, archive_run_id)"
  archive_runs ||--o| archive_retention : "archive_run_id (PK)"
  backup_verifications ||--o{ archive_retention : "verification_id (must be passed)"
  restore_tests ||--o{ archive_retention : "restore_test_id (must be passed)"
  archive_runs ||--o{ deletion_approvals : "archive_run_id"
  profiles ||--o{ deletion_approvals : "approved_by (must be Owner)"
```
Lifecycle FK guarantee: `archive_retention` can reference only verification/restore rows that are `passed`, for the same backup run — enforced by trigger + `ops.start_retention` (schema §6). `deletion_approvals` cannot execute unless retention is `expired`, approval is by the Owner, and approval is still valid.

## 4. Communication, schedule, notifications
```mermaid
erDiagram
  academic_years ||--o{ conversations : "academic_year_id"
  subjects ||--o| conversations : "subject conversation (partial unique)"
  profiles ||--o{ conversations : "user_low / user_high (private pair)"
  conversations ||--o{ messages : "conversation_id"
  profiles ||--o{ messages : "sender_id"
  messages ||--o{ message_revisions : "message_id"
  messages ||--o{ message_attachments : "message_id CASCADE"
  files ||--o{ message_attachments : "file_id"
  conversations ||--o{ conversation_user_state : "conversation_id CASCADE"
  profiles ||--o{ conversation_user_state : "user_id"
  academic_years ||--o{ events : "academic_year_id"
  subjects ||--o{ events : "(subject_id, year) nullable"
  events ||--o{ event_participants : "event_id CASCADE"
  profiles ||--o{ event_participants : "user_id"
  profiles ||--o{ reminders : "user_id"
  events ||--o{ reminders : "event_id (xor assignment_id)"
  assignments ||--o{ reminders : "assignment_id"
  profiles ||--o{ notifications : "recipient_id"
  profiles ||--o{ notification_preferences : "user_id"
```

## 5. Relationship register (cardinality · FK owner · delete · snapshot · RLS)
| Relationship | Card. | FK on | Delete / null | History snapshot needed? | RLS-relevant |
|---|---|---|---|---|---|
| auth.users → profiles | 1:1 | profiles.id | RESTRICT | no (anonymize, D-029) | yes |
| profiles → admin_permission_grants | 1:N | grants | RESTRICT; revoked via `revoked_at` | grants are history rows | yes |
| academic_years → memberships | 1:N | memberships | RESTRICT; never deleted | **yes** — rows are the history | yes |
| academic_years → member_snapshots | 1:N | snapshots | RESTRICT; immutable | **yes** (authorization snapshot) | yes |
| subjects → subject_enrollments | 1:N | enrollments | RESTRICT | via `ended_at` | yes |
| subjects → lessons/assignments/events/conversations | 1:N | child (composite) | RESTRICT | year-frozen | yes |
| assignments → submissions | 1:N (unique per student) | submissions | RESTRICT | immutable versions | yes |
| submissions → submission_versions | 1:N | versions | RESTRICT | immutable | yes |
| submission_versions → grades | 1:0..1 | grades | RESTRICT | `grade_revisions` | yes |
| notes → note_shares | 1:N | shares | CASCADE | no | yes |
| lessons → lesson_resources | 1:N | resources | CASCADE | no | yes |
| folders → folders | 1:N self | child | RESTRICT; cycle trigger | no | yes |
| files → file_versions → drive_objects | 1:N → 1:1 | child | RESTRICT | versions | drive_objects server-only |
| conversations → messages | 1:N | messages | RESTRICT | revisions (server-only) | yes |
| archive_runs → backup_runs → verifications/restore_tests | 1:N | child (composite) | RESTRICT | immutable evidence | yes (admin read) |
| archive_runs → archive_retention | 1:0..1 | retention | RESTRICT | clock evidence | yes |
| archive_runs → deletion_approvals | 1:N | approvals | RESTRICT | approval evidence | yes |

## 6. Checks performed (design-time, not executed)
- **Orphans:** every table appears in at least one diagram or is a documented singleton/standalone (`classroom`, `system_state`, `idempotency_keys`, `background_jobs`).
- **Cycles:** `profiles ↔ files` (avatar) is the only FK cycle; resolved by adding `profiles.avatar_file_id` in migration `0009` after `files` exists, nullable, `SET NULL`.
- **Same-year integrity:** composite FKs on every year-scoped child.
- **Cardinality mismatches found:** none after composite-FK design; open ones are product decisions (D-020/021/022).
- **Multi-tenancy:** no `school_id`/`tenant_id` column anywhere.
