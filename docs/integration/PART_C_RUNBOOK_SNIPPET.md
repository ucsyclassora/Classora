# Runbook snippet (Part C)

## Environment

No new variables. (Archive needs Drive/backup-destination variables only once the `// MERGE(Part A)` stubs are replaced.)

## Database

`npm run db:reset` / `supabase db push` applies, after 0017: `…000018_learning`, `…000019_notes`, `…000020_archive`, `…000021_cross_module_fks` (existing),
`…000022_cross_module_fks_3`. Then `npm run db:test` (pgTAP 016, 017, 018, 019 are new/extended). Order matters: 0022 needs 0016 (files) and 0019.

## Jobs (existing cron `POST /api/v1/internal/jobs/run`)

`learning.assignment_due_soon`, `files.expire_stale_uploads`, and the archive label sweeps `archive.sweep_retention`, `archive.expire_approvals`
(enqueued with `run_at` = retention end / approval end). **No job ever deletes archived data (INV-11).**

## Archiving a school year (Owner only, needs a fresh login)

`POST /api/v1/academic-years/{yearId}/archive` freezes the year, snapshots members and creates the archive run (`frozen`).
Then, as staff with `archive.operate`: `POST /api/v1/archive/runs/{id}/backup` -> `/verify` -> `/restore-test` -> `/retention/start`.
Backup answers 503 `drive.not_connected` until real storage is wired. Permanent deletion: request -> Owner approval (re-auth, typed confirmation,
valid 7 days) -> execute; execution is a fail-closed stub today.
