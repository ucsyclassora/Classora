# Merge status — A (chat leftovers + schedule) + B1 (files) + C1 (learning)

Merged in a fresh tree: Part A full project as base, Part B and Part C change sets overlaid. The only overlapping files were
`ROUTE_TABLE.md` (regenerated), `scripts/lib/sql-lint.mjs` and `001_foundation_structure.sql` (B's version is a strict superset),
`files/index.ts` and `learning/index.ts` (additive). No manual conflict resolution was needed.

## Merge-owner wiring done here

- `learning/server.ts`: real `getFilesPort()` (was a fail-closed stub). `schedule/server.ts`: real `getAssignmentReadPort()`.
- `communication/server.ts`: real `getFilesPort()`; exports `messageAttachmentResolver` (referenceType `message_attachment`).
- `composition/job-handlers.ts`: registers `learning.assignment_due_soon` and `files.expire_stale_uploads` (lazy handlers) next to the reminder job.
- `composition/event-wiring.ts`: learning notification source wired; chat's file-reference resolver registered at boot.
- Migration `20261214000021_cross_module_fks.sql` + pgTAP `020`: `message_attachments.file_id`, `lesson_resources.file_id`,
  `submission_files.file_id` -> `files(id)`; `reminders.assignment_id` -> `assignments(id)` (all ON DELETE RESTRICT).
  Tests 012/013/016 now create real `files` / `assignments` rows.

## Verified (executed on the merged tree)

tsc 0 errors · eslint 0 errors (2 known warnings) · vitest 83 files / 819 tests · check:boundaries|wiring|migrations|sql|secrets ·
PostgreSQL 16 + pgTAP: migrations 0001-0016, 0018, 0021 apply; pgTAP 001-014, 016, 020 pass ·
`STRICT_BUILD=1 next build` OK · `check-client-bundle` OK.

## NOT done yet (see PART_*_PROGRESS.md)

- drive (B2: migration 0017, OAuth routes, real gateway to replace `createDisabledDriveGateway()` in `files-server/server.ts`), `/files/upload-options`
- notes (C2: migration 0019) and archive (C3: migration 0020, pgTAP 018/019)
- file-reference resolvers for learning (`lesson_resource`, `assignment_resource`, `submission_version`) and notes (`note_attachment`)
- cron GET trigger, `vercel.json`, deploy runbook (merge of the three snippets), CHANGELOG/ROADMAP, final release report
- Not run anywhere: live Supabase project, PostgREST integration, Playwright, real Google OAuth, multi-instance rate limiting
