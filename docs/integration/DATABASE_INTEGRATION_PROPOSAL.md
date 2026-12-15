# DATABASE_INTEGRATION_PROPOSAL (proposal only; no migration was created or run)

Member 1 has final approval. Nothing under `supabase/**` was modified.

## 1. Canonical inventory
**Existing (migrations 001-009, Foundation v0.1.1-stabilized):** `profiles`, `audit_events`, `system_state`, `permission_catalog`, `admin_permission_grants`,
`idempotency_keys`, `background_jobs`, `classroom`, `academic_years`, `academic_year_memberships`, `academic_year_member_snapshots`, `subjects`, `subject_enrollments`.

**Proposed by members (from their SCHEMA/PERSISTENCE proposals, unchanged here):**
| Owner | Tables |
|---|---|
| Member 3 | `lessons`, `lesson_resources`, `assignments`, `submissions`, `submission_versions`, `grades`, `grade_revisions`, `notes`, `note_shares` |
| Member 4 | `folders`, `files`, `file_versions`, `drive_objects`, `upload_sessions`, `file_permissions`, `drive_connections`, `archive_runs`, `backup_runs`, `backup_verifications`, `archive_retention`, `deletion_approvals` |
| Member 5 | `conversations`, `conversation_user_state`, `messages`, `message_attachments`, `events`, `event_participants`, `reminders`, `notifications`, `notification_preferences` |
| Member 2 | text proposals only (see `docs/proposals/member-2/SCHEMA_PROPOSAL.md`); identity/classroom adapters exist |

No duplicate table names were found across members. Audit/idempotency/jobs tables are shared Foundation tables, not re-proposed.

## 2. Drive dual-storage requirements (new, from this integration)
`drive_connections` (extends Member 4 proposal):
- `kind text not null check (kind in ('owner','personal'))`
- `owner_user_id uuid not null references profiles(id)`; for `personal`, `owner_user_id = connected_by`
- **partial unique indexes:** one non-revoked row per scope: `unique (kind) where kind='owner' and status <> 'revoked'` and `unique (owner_user_id) where kind='personal' and status <> 'revoked'`
- check: `kind='owner'` row only when `owner_user_id` is the current Owner (enforced in the connect function)
- `account_label` retained (reconnect rule compares it); refresh token column stays ciphertext-only, **no select grant to `authenticated`**

`files` (file-level, because versions never change destination):
- `storage_type text not null check in ('owner_drive','personal_drive')`
- `storage_owner_id uuid not null references profiles(id)`
- `drive_connection_id uuid not null references drive_connections(id)` (provenance; reads use the reconnect rule)
- check: `(storage_type='personal_drive') = (visibility='private' and purpose='note_attachment')` (assumption A-1/A-2, adjust with the decision)
- check: `storage_type='personal_drive'` implies `storage_owner_id = owner_id`
- `subject_id uuid null references subjects(id)` (**not implemented in code**; needed for Subject-level audience)
- index `(storage_type, storage_owner_id)`; `(academic_year_id, subject_id)`
- existing concepts kept: `mime_type`, `size_bytes`, upload state, timestamps (`timestamptz`), Drive file id on `drive_objects`

`upload_sessions`: no change; session URI ciphertext only readable server-side.

## 3. RLS and authorization
- `files`/`drive_objects`/`file_versions`: select policy must reproduce `decideFile`: owner; explicit `file_permissions`; folder-chain grant **only** for visibility `shared`; `class` for year members (interval-based, see 4); **no** admin/Owner bypass for `private`.
- A `private` row must not be selectable by other Subject members, so listing/counting RPCs must filter in SQL, not post-filter.
- `drive_connections`: no policy exposing rows to clients at all; access only through `security definer` functions or the service role on the server. A member can never read another member's row.
- Insert path for `files` must derive `storage_*` inside an RPC from `auth.uid()` + privacy; no client-writable `storage_*` columns.
- RLS or function changes need an entry in the approval list below.

## 4. Academic-year membership
Code still uses a boolean `ClassroomPort.wasMember`/`isCurrentMember`. Archive authorization needs interval checks
(`academic_year_memberships.joined_at/ended_at`, `subject_enrollments.created_at/ended_at`, both exist). Proposal: RPC `member_during(user, year, at)` used by files, chat and schedule.

## 5. RPC / function requirements
`init_upload(privacy, ...)` (derives storage and checks consistency), `complete_upload`, `route_file_storage(file_id)` (returns placement for the server only),
`connect_personal_drive` / `disconnect_personal_drive`, `enqueue_backup` (excludes `storage_type='personal_drive'`), `member_during`.

## 6. Audit
Reuse `audit_events` and existing actions (`drive.connected`/`drive.disconnected` now carry `kind`). Proposed new actions: `file.storage_routed` (optional), `drive.personal_connected` if a distinct action is wanted. Action catalog is a shared contract: Member 1 decides.

## 7. Migration ordering proposal
After 009: (10) enums for storage/purpose additions, (11) `folders`/`files`/`file_versions`/`drive_objects`/`upload_sessions`/`file_permissions` with the columns above, (12) `drive_connections` (+partial uniques),
(13) Member 3 tables, (14) Member 5 tables, (15) archive/backup tables, (16) RLS + RPCs, (17) pgTAP tests. Do not reorder 001-009.

## 8. Approval-required changes
1. New `drive_connections.kind/owner_user_id` and the partial uniques. 2. New `files.storage_*` columns + checks. 3. `files.subject_id`.
4. Any new purpose (e.g. `study_file`) in `FILE_PURPOSES` (shared contract, protected). 5. Shared `InitUploadRequest` stays untouched; the module-local `InitUploadWithPrivacyRequest` is used instead; promote it to the shared contract only if Member 1 agrees.
6. `ClassroomPort` interval-based membership. 7. Announcement persistence (below).
**Announcements:** there is no `announcements` table; Member 5 only fans out notifications. Proposed `announcements(id, academic_year_id, title, body, audience, created_by, created_at)` + `announcement_attachments(announcement_id, file_id)`; attachment authorization must go through the shared file resolver.
