# Schema proposal (Member 4) — PROPOSAL ONLY

> No migration was written, edited or executed. Migrations 001–008 are untouched. Nothing below exists in the
> database. The module code reaches these tables only through the repository ports in
> `src/modules/{files,archive,drive}/ports.ts` + `types.ts`; the in-memory adapters in `testing/` are the only
> implementations. Member 1 owns final names, ordering and RLS.

The Account-1 `DATABASE_SCHEMA.md` §6 design is used as the base. Differences / defects found while implementing it:

## Defects in the Account-1 design that the code had to work around

1. **`archive_runs.state` CHECK list has no `deletion_requested`**, although the state diagram has it. The code models
   "requested" as `deletion_approvals.state = 'requested'` while the run stays `retention_expired`. Please keep it that way
   (or add the state **and** change `domain/states.ts`).
2. **Verification and restore evidence reference a single `backup_run_id`, but a complete backup is two runs** (database + Drive).
   The code groups them by `(archive_run_id, attempt)`. Proposed: add `attempt int not null` to `backup_runs`, and
   `attempt` (or a `backup_set_id`) to `backup_verifications` and `restore_tests`.
3. Verification/restore **checks** must be stored (`checks jsonb`: `[{id, passed, detail}]`) — the pass/fail boolean alone cannot
   show _why_ a run failed.
4. The manifest must be persisted (`backup_runs.manifest jsonb` or a destination object) — verification re-reads it.
5. `file_permissions` needs **both** `file_id` and `folder_id` targets (exactly one non-null) and `revoked_at` (grants are revoked, never deleted).

## Tables the code expects (columns map 1:1 to `types.ts`)

| Table                                   | Key columns                                                                                                                                                                                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `folders`                               | `id, parent_id, academic_year_id (null ok), owner_id, name, visibility, inherit_permissions, created_at, deleted_at`; unique `(coalesce(parent_id,'0000…'), coalesce(academic_year_id,'0000…'), lower(name)) where deleted_at is null`    |
| `files`                                 | `id, owner_id, folder_id, academic_year_id (null ok), purpose, display_name, visibility, created_at, updated_at, deleted_at, deleted_by`                                                                                                  |
| `file_versions`                         | `id, file_id, version_no, mime_type, size_bytes, upload_state, created_by, created_at`; unique `(file_id, version_no)`                                                                                                                    |
| `drive_objects`                         | `file_version_id pk, drive_file_id, drive_md5, drive_size_bytes, verified_at` — **no read policy for `authenticated`**                                                                                                                    |
| `upload_sessions`                       | `id, file_version_id, file_id, created_by, session_uri_ciphertext, key_id, expected_size_bytes, expected_mime_type, state, expires_at, created_at` — **no read policy for `authenticated`**                                               |
| `file_permissions`                      | `id, file_id xor folder_id, grantee_user_id, access ('read'                                                                                                                                                                               | 'write'), granted_by, granted_at, expires_at, revoked_at` |
| `drive_connections`                     | `id, provider, account_label, root_folder_drive_id, scopes, refresh_token_ciphertext, key_id, status, connected_by, connected_at, revoked_at` — **Owner-only; no client policy; one active row**                                          |
| `archive_runs`                          | `id, academic_year_id, state, initiated_by, created_at, state_changed_at, failure_reason`                                                                                                                                                 |
| `backup_runs`                           | `id, archive_run_id, attempt, kind, state, started_at, finished_at, manifest_sha256, row_counts jsonb, file_count, total_bytes, location_ref, error`, manifest                                                                            |
| `backup_verifications`, `restore_tests` | **insert-only**: `id, archive_run_id, attempt, state, checks jsonb, verified_at/tested_at, by`; restore adds `evidence_sha256`                                                                                                            |
| `archive_retention`                     | `archive_run_id pk, verification_id, restore_test_id, started_at, expires_at, state ('running','expired','held','closed')`                                                                                                                |
| `deletion_approvals`                    | `id, archive_run_id, requested_by, requested_at, scope_sha256, state, approved_by, approved_at, approval_evidence jsonb, approval_valid_until, executed_at, executed_by`; partial unique index: one open (`requested`/`approved`) per run |

## SQL-level requirements the in-memory adapters imitate

- `commitVerifiedUpload` = **one transaction** (version → `complete`, `drive_objects` insert, session → `completed`).
- `transitionRun` = compare-and-set (`update … where id=$1 and state=$2 returning`), implemented inside the `ops.*` functions.
- Keyset pagination on `(created_at desc, id desc)`.
- `can_read_file(user, file)` SQL function must implement the **same** decision table as `files/domain/access.ts`
  (owner; explicit grant; folder grant through inheriting folders for `shared` files; `class` for eligible members;
  `admin_only` + permission; reference resolvers; archived year ⇒ historical membership). The TypeScript policy is the
  specification for the SQL and the pgTAP tests (`docs` table in `TEST_CHECKLIST.md`).
- OPS-marked audit events (`drive.*`, `archive.*`) are recorded by the database functions in the catalog. The services call
  `AuditService` themselves, so **the composition root must pass a no-op `AuditService` for those events** (or Member 1 removes the app-side calls) to avoid double entries.
