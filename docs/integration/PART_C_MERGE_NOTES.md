# Part C merge notes (C1 learning, C2 notes, C3 archive, C4 chat window)

Baseline: `Classora-MERGED-A-B1-C1-verified.zip`. Result: `Classora-PartC2C3-verified.zip` (full tree) and `Classora-PartC-changes.zip` (only added/changed files).

## (a) Files outside the Part C modules that were touched

- `src/composition/event-wiring.ts` — registers learning resolvers and `noteAttachmentResolver` (allowed by the addendum).
- `src/composition/job-handlers.ts` — registers `archive.sweep_retention` and `archive.expire_approvals` (label sweeps only; never deletion).
- `src/composition/attachments.ts` (new) — router behind `/api/v1/attachments`.
- `src/app/api/v1/{notes,attachments,archive}/**`, `src/app/api/v1/academic-years/[yearId]/archive/route.ts` (new, one-line route files).
- `scripts/lib/sql-lint.mjs` (`SERVER_ONLY_TABLES`, append) and `supabase/tests/database/001_foundation_structure.sql` (server-only allow-list, append): the 7 archive tables.
- `docs/integration/ROUTE_TABLE.md` (regenerated with `node scripts/check-api-wiring.mjs --write`), `docs/integration/PART_C_*.md`.
- Merge-owner files NOT edited: jobs run route, next.config.ts, package.json/lock, vercel.json, CHANGELOG, ROADMAP, deploy runbook, FINAL_PROGRESS, RC3 progress.
- Learning module (own scope of this task): `adapters/file-links.ts`, `adapters/ops-learning.ts`, `server.ts`, `index.ts` — resolvers for `lesson_resource`, `assignment_resource`, `submission_version`.
- New sibling module `src/modules/archive-server/` (server composition of archive; same reason as `files-server`: archive's index is imported by client components).

## (b) Cross-module FKs

Done in the NEW migration `20261214000022_cross_module_fks_3.sql`: `note_attachments.file_id -> files(id)` plus a guard trigger (owner, purpose, year, private-on-shared)
and `ops.notes_file_readable`, `ops.learning_file_readable`. Migration 0021 was not edited. Archive adds no FK to other modules' tables beyond `academic_years` / `profiles`.
Wanted by someone else: schedule -> `assignments(id)` (still yours).

## (c) Job handlers (already registered in `src/composition/job-handlers.ts`)

| jobType                                                                                                              | factory                                                | enqueued by                                |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| `archive.sweep_retention`                                                                                            | `getArchiveJobHandlers()` (`@/modules/archive-server`) | `startRetention`, `run_at` = window end    |
| `archive.expire_approvals`                                                                                           | same                                                   | `approveDeletion`, `run_at` = approval end |
| Permanent deletion is NOT a job (INV-11); `src/modules/archive/jobs.test.ts` proves the job service cannot reach it. |

## (d) Notification sources / handlers

No new sources. `year.archived` is published by the archive-year route; schedule's existing subscriber cancels the year's reminders.
Notes publish no notifications. Event publishing for archive run steps: none (audit only).

## (e) Env vars / runbook

No new variables. See `PART_C_RUNBOOK_SNIPPET.md`.

## (f) Open items / stubs to replace (`// MERGE(Part A)` in `src/modules/archive-server/server.ts`)

| Port                                                                                                                                                           | Today                                                   | Needs                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------- |
| `DatabaseExporter` (export + read back)                                                                                                                        | `unavailableExporter` -> 503 `drive.not_connected`      | real export to the backup destination (D-009) |
| backup `DriveGateway` + `backupParentDriveId`                                                                                                                  | `createDisabledDriveGateway()`                          | connected Drive                               |
| `RestoreExecutor`                                                                                                                                              | `unavailableRestorer`                                   | scratch project restore                       |
| `DeletionExecutor.execute`                                                                                                                                     | fail-closed stub (`describeScope` is DB-only and works) | real purge after D-010 approval               |
| Others: Owner decisions D-009 / D-010 / D-033 are implemented as the documented recommendations; `assignment_resource` has no storage;                         |
| no UI button to archive a year; R-6 `/me/archive/...` not implemented; CR-1 (notification preferences) still open.                                             |
| Known limit of the database guards: evidence CONTENT (`checks`, `evidence_sha256`, manifest vs `manifest_sha256`) is asserted by the service; the database     |
| enforces order, clock stamps, immutability, latest-evidence and Owner/re-auth rules, not that a backup really exists. An independent read of migration 0020    |
| found 3 ways around retention/hold and a few weak checks; they were fixed (closed window, stale/superseded evidence, DB-stamped `executed_at`, recent re-auth, |
| backup attempt/state rules, `FOR SHARE` on the retention row) and covered by pgTAP 018.                                                                        |

## (g) Commands run in /home/claude/rc and results (final run)

| Command                                                                                                                              | Result                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `npm ci` + `tools/local-db-verify.sh` on baseline                                                                                    | ok, expected baseline (tsc 0, vitest 83 files / 819 tests, pgTAP 001-014/016/020) |
| `su postgres -c "… tools/local-db-verify.sh"` (PostgreSQL 16 + pgTAP, local shim)                                                    | exit 0: 001-014, 016, **017 (50)**, **018 (76)**, **019 (20)**, 020 all ok        |
| `npx tsc --noEmit`                                                                                                                   | 0 errors                                                                          |
| `npx eslint .`                                                                                                                       | 0 errors, 2 warnings (existing, `ChatScreen.tsx`)                                 |
| `npx vitest run`                                                                                                                     | 90 files / 863 tests passed                                                       |
| `npm run check:boundaries / check:wiring / check:migrations / check:sql / check:secrets`                                             | all OK (see PROGRESS)                                                             |
| `NEXT_TELEMETRY_DISABLED=1 STRICT_BUILD=1 npx next build`                                                                            | exit 0                                                                            |
| `node scripts/check-client-bundle.mjs`                                                                                               | OK (163 files)                                                                    |
| every path in `archive/ui/api.ts` vs `ROUTE_TABLE.md`                                                                                | all 9 mounted (+ C-4 year archive)                                                |
| NOT run: live Supabase, PostgREST (adapters only against a fake client), Playwright, real Google OAuth, any step needing real Drive. |

## (h) Smoke tests after merge (NOT run by Part C)

- notes: create a note -> share with a classmate -> classmate opens it -> change to private -> classmate gets 404.
- archive: `POST /academic-years/{id}/archive` (Owner, fresh login) -> `/archive/runs/{runId}/backup` (503 until Drive) -> `/verify` -> `/restore-test` -> `/retention/start`.
- learning: assignment published -> student sees it -> submits -> grade released -> student gets the notification.
