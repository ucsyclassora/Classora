# A_CHANGED_FILES — Account A vs the merge candidate

Counts: **added 14 · modified 27 · deleted 2**

Phases 0–1 only; later phases will extend this list. (This file itself is also new and not counted above.)

## Added (14)

- `docs/integration/A_BASELINE.md` — integration documentation (Account A)
- `docs/integration/A_HANDOFF.md` — integration documentation (Account A)
- `docs/integration/A_I18N_KEYS_NEEDED.md` — integration documentation (Account A)
- `docs/integration/A_PROGRESS.md` — integration documentation (Account A)
- `docs/integration/A_TO_B_NOTES.md` — integration documentation (Account A)
- `docs/integration/CONTRACT_CHANGES.md` — integration documentation (Account A)
- `docs/integration/ROUTE_TABLE.md` — integration documentation (Account A)
- `src/shared/contracts/attachments.ts` — new contract file (D-V2)
- `src/shared/contracts/feed.ts` — new contract file (D-V2)
- `src/shared/contracts/notepad.ts` — new contract file (D-V2)
- `src/shared/contracts/personal-drive.ts` — new contract file (D-V2)
- `src/shared/contracts/v2-contracts.test.ts` — new tests for the v2 contracts
- `supabase/migrations/20261213000010_permission_announcements_manage.sql` — new: announcements.manage catalog row
- `supabase/tests/database/008_permission_announcements.sql` — new pgTAP (not executed)

## Modified (27)

- `.github/CODEOWNERS` — sole-integrator wording; single owner handle placeholder
- `CHANGELOG.md` — Unreleased integration entry
- `INTEGRATION_STATUS.md` — replaced obsolete "not approved" status; honest current state
- `README.md` — header/status line updated; links to baseline
- `docs/architecture/DECISIONS.md` — D-V2-001…005, P1-01…P1-08, numbering note appended
- `docs/architecture/MODULE_INTAKE_POLICY.md` — obsolete intake gate retired; binding engineering rules kept
- `docs/architecture/OWNER_NEXT_STEPS.md` — merge approved; new owner steps
- `docs/reports/HANDOFF_REPORT.md` — superseded banner, release conditions updated
- `docs/reports/VERIFICATION_REPORT.md` — banner marked historical/superseded
- `src/modules/communication/testing/world.ts` — fixture FileRecord carries storageTarget
- `src/modules/files/domain/access.test.ts` — fixture carries sharing
- `src/modules/files/domain/access.ts` — MANAGED_PURPOSES includes assignment_resource
- `src/modules/files/domain/policy.ts` — PURPOSE_RULES.assignment_resource
- `src/modules/files/http/routes.test.ts` — fixtures carry sharing
- `src/modules/files/service/files-service.test.ts` — fixture carries sharing
- `src/modules/files/service/view.ts` — toFileRecord fills storageTarget
- `src/modules/files/types.ts` — StoredFile.storageTarget? (optional until Phase 3)
- `src/shared/contracts/auth.ts` — +announcements.manage (catalog 35)
- `src/shared/contracts/errors.ts` — +5 error codes and HTTP statuses
- `src/shared/contracts/events.ts` — +announcement.created, year.activated, subject.created, message.updated
- `src/shared/contracts/files.ts` — +assignment_resource, storageTarget, InitUploadRequest.sharing/subjectId
- `src/shared/contracts/ids.ts` — +AnnouncementId, AttachmentId, DriveConnectionId
- `src/shared/contracts/index.ts` — re-export new contract files
- `src/shared/contracts/permission-catalog.parity.test.ts` — 35 keys + announcements.manage flags
- `src/shared/contracts/ports.ts` — +AttachmentPort, MembershipWindowPort, referenceType values
- `supabase/tests/database/001_foundation_structure.sql` — catalog count 34→35
- `supabase/tests/database/004_account_role_permission_ops.sql` — Owner effective permissions 34→35

## Deleted (2)

- `m2.patch` — removed — already applied
- `m4.patch` — removed — already applied
