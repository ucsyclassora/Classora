# A_PROGRESS — Account A (Backend / Data / Platform)

Resume rule: a new chat gets the latest `Classora-A-Result.zip` + the same prompt + `01_INTEGRATION_SPEC.md` + `contracts-reference.zip` and continues at the first ☐ below.

## Phase 0 — Verify the base

- ☑ File lists and hashes diffed against Foundation v0.1.1 and Member 2/3/4/5 ZIPs — nothing missing/overwritten (`A_BASELINE.md` §1)
- ☑ Offline gates re-run, baseline recorded (`A_BASELINE.md` §2); real gates UNVERIFIED (no network/Docker)
- ☑ Obsolete banners replaced: INTEGRATION_STATUS.md, MODULE_INTAKE_POLICY.md, VERIFICATION_REPORT.md, HANDOFF_REPORT.md, OWNER_NEXT_STEPS.md, CODEOWNERS wording, README, CHANGELOG
- ☑ `m2.patch`, `m4.patch` removed; no nested `.git` in tree

## Phase 1 — Contracts ☑ (with the open items listed under "Next chat starts here")

- ☑ `feed.ts`, `notepad.ts`, `personal-drive.ts`, `attachments.ts` added to `src/shared/contracts/`; `patches.md` applied (ids, error codes + HTTP map, `announcements.manage` 34→35, `assignment_resource`, `FileRecord.storageTarget`, `InitUploadRequest.sharing/subjectId`, `AttachmentPort`, `FileReferenceResolver` types, events)
- ☑ Migration 0010 (permission seed) + pgTAP 008 written; pgTAP 001/004 counts updated (**not executed**)
- ☑ `v2-contracts.test.ts` (15 tests) + parity test updated; 677/677 non-UI tests pass in the **shim** harness (not real Vitest)
- ☑ `CONTRACT_CHANGES.md`, `DECISIONS.md` (D-V2-001…005, P1-01…P1-08, numbering note), `A_TO_B_NOTES.md`, `A_I18N_KEYS_NEEDED.md` (5 error codes), `ROUTE_TABLE.md` (current state only)
- ☑ A-side compile fallout fixed: `communication/testing/world.ts`, `files/domain/{access.test,policy,access}.ts`
- ☐ P1 decisions are **recorded** but only P1-01 (`MembershipWindowPort`, interface only) and P1-05 (`message.updated`) have contract code; their implementations are Phase 2/3 work
- ☐ B-owned compile breaks remain by design: `files/ui/FilesPage.test.tsx`, `files/ui/useUploads.ts` (see `A_TO_B_NOTES.md`)

## Phase 2 — Database (migrations + pgTAP) ☐

## Phase 3 — Persistence adapters & services ☐

## Phase 4 — Composition root & API routes ☐

## Phase 5 — Hardening, tests, docs ☐

## Next chat starts here

Continue with **Phase 2 — Database**. Migration order (renumbered; 0010 already exists): 0011 files core (incl. `profiles.avatar_file_id` FK, `storage_target`, `drive_connection_id`) · learning · notes + communication (`payload_fingerprint`, `seq`) ·
schedule + notifications · archive/deletion (`backup_set_id`) · drive state (scope `platform`/`user`) · announcements + `ops.*_announcement` · personal_notepads + `save_my_notepad` · attachments (+ `private.can_read_attachment_target`, `can_read_file` per R6) ·
RLS completion + year-freeze triggers · grant/policy audit · scheduler hooks (disabled). Also write `docs/integration/A_ATTACHMENT_MIGRATION_NOTES.md` and update `docs/architecture/MIGRATION_PLAN.md`.
Before starting: run `node scripts/check-*.mjs` and the shim tests (see `A_BASELINE.md`) to confirm the zip is intact.
