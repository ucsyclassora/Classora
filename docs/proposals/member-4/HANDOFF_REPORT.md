# Member 4 handoff report — Files, Google Drive & Backup

Branch: **`feature/member-4-files-drive-backup`** was created in a local scratch Git repository, because the supplied package was **not a Git checkout**.
No commit touched `main`. The ZIP contains the updated repository **without** `.git`; apply `member-4.patch` (included at the ZIP root) with `git apply` on a branch of your real repository.

## 1. Features actually implemented (code + passing tests, against fakes)

**files** — upload init/complete/cancel/resume with server-side verification (size, magic-byte sniff, quota, year writable, single Drive object by marker); quarantine; versions;
download authorization with hardened headers and ranges; list/get/rename/move/visibility/soft-delete/moderate; folders (cycle/depth/unique names/shares);
file & folder sharing with eligibility/expiry/audit; one access decision function covering private, shared, class, admin-only, references, folder inheritance and archive rules;
the shared `FilesPort`; route adapters for F-1…F-9; UI (files page with upload queue, progress, cancel, retry, rename, share, delete) and a chunked resumable uploader.

**drive** — Google Drive gateway, OAuth (PKCE + signed state), encrypted refresh token handling, token provider, F-10 route adapters, Owner panel UI, disabled-mode.

**archive** — run state machine, backup orchestration (DB export port + Drive copies + manifest), verification (5 checks), restore-test evaluation (6 checks), retention clock,
deletion request/approve/execute with Owner + re-auth + typed confirmation + scope-hash guards, sweeps, R-1…R-5 route adapters, archive page.

## 2. NOT implemented / cannot claim

No Supabase adapter or SQL (no approved tables); no `src/app/api/**` route files; no real database exporter / restore executor / permanent deletion; no job wiring; no R-6;
no live Google test; no `next build` completion; no native-reviewed Burmese. **No persistence, deployment, OAuth or Drive behaviour is claimed as working end-to-end.**

## 3. Files

99 files added, 0 modified, 0 deleted — full list with line counts in `CHANGED_FILES_MANIFEST.md`.
`src/modules/files/**`, `src/modules/drive/**`, `src/modules/archive/**`, `src/app/files/page.tsx`, `src/app/drive/page.tsx`, `src/app/archive/page.tsx`, `docs/proposals/member-4/**`.
Protected paths (`src/shared/contracts`, `src/platform`, `supabase`, package/lock/config files, root layout, `AppShell`, global CSS) were diffed against the baseline: **unchanged**.

## 4. Shared contracts reused (imported only from `@/shared/contracts`)

`FileId, FolderId, UserId, AcademicYearId, ArchiveRunId, FileRecord, Folder, InitUploadRequest/Response, FILE_PURPOSES, FILE_VISIBILITIES, UPLOAD_STATES, PageQuery, AuthContext, Role, PermissionKey,
AccountStatus, ApiResponse/AppError + error codes, Result/ok/err, ClassroomPort, FilesPort, FileReferenceResolver, AuthorizationService, AuditService, AUDIT_ACTIONS, AcademicYear`.
Platform helpers reused: `withApi`, `jsonOk/jsonError`, `parseJsonBody/parseQuery`, `requireRecentReauth`, `notFound`, rate limiter + `RATE_LIMIT_RULES.uploadInit`, idempotency types (injected), test helpers.

## 5. Module-local types (and why not shared)

`StoredFile/Version/Folder/Grant/UploadSession/DriveObject`, `FileVersionId`, `GrantView`, `DriveStatusDto`, `DriveConnectionRecord`, `ArchiveRun/BackupRun/BackupVerification/RestoreTest/ArchiveRetention/DeletionApproval`,
`ArchiveRunView`, `DeletionView`, ports (`FileStore`, `ShareStore`, `GranteeDirectory`, `ArchiveRepository`, `DatabaseExporter`, …). They are server-side persistence shapes or views no other module consumes yet. Proposals in `CONTRACT_PROPOSALS.md`.

## 6. Proposed changes (all documents, nothing applied)

Schema → `SCHEMA_PROPOSAL.md` (incl. 5 defects in the Account-1 design) · API → `API_PROPOSAL.md` · contracts/permissions/audit/rate-limit → `CONTRACT_PROPOSALS.md` ·
i18n → `I18N_KEYS.md` · Foundation fixes → `FOUNDATION_CHANGE_REQUEST.md` · decisions/assumptions → `OPEN_ITEMS.md`.

## 7. Database tables referenced

**Existing (migrations 001–008): none.** The code issues no SQL. **Proposed only:** `folders, files, file_versions, drive_objects, upload_sessions, file_permissions, drive_connections, archive_runs, backup_runs, backup_verifications, restore_tests, archive_retention, deletion_approvals`.

## 8. Tests

`TEST_RESULTS.md`: 321 passing (125 baseline + 196 new), 0 new type/lint errors, Prettier-clean on my paths, boundary/secret/migration scripts OK. Pre-existing: 2 type errors, 18 lint errors in protected files.

## 9. Wiring Member 1 must do

Routes, nav items, composition root, jobs, env additions → `INTEGRATION_NOTES.md`. UI routes: `/files`, `/drive` (Owner), `/archive` (staff).

## 10. Known gaps and blockers

See `OPEN_ITEMS.md`. Most important: (1) no approved schema → no persistence; (2) D-013 limits are placeholders; (3) spike S3 — `drive.file` vs root folder — unresolved and untested; (4) sharing needs an identity-module account-status lookup; (5) backups need a job runner;
(6) OPS-audited events may be double-recorded unless a no-op `AuditService` is injected; (7) component tests used a doubled shared UI.
**What cannot yet be end-to-end tested:** anything touching Google, Supabase/RLS, real concurrency, large files, real restore/deletion, real browsers/screen readers.
