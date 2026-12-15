# `archive` module (Member 4)

Backup → verification → restore test → retention → Owner-approved permanent deletion, as a guarded state machine.
**Nothing is ever deleted automatically.**

## Implemented (unit-tested with fakes)

- `domain/states.ts` — transition table identical to the proposed `archive_runs.state` CHECK list.
- `domain/verification.ts` (V1 completeness, V2 per-file size+md5, V3 DB row counts, V4 manifest hash, V5 export read-back hash) and
  `domain/restore.ts` (R3 counts, R4 integrity, R5 file samples, R6/R7 archive-access probes, R9 scratch wiped) — **every check must pass; a missing checksum is a failure, not a pass**.
- `domain/retention.ts` — UTC calendar-month arithmetic with end-of-month clamping; clock starts when **both** checks have passed; eligibility is computed from the clock, never from a stored label.
- `domain/deletion.ts` + `service.ts` — request → approve → execute: Owner role **and** `archive.approve_deletion`, fresh re-authentication, exact typed phrase (`DELETE <year label>`), scope-hash re-check at approve **and** execute, 7-day approval window, holds block everything.
- `http/routes.ts` — R-1…R-5. `ui/ArchivePage.tsx` — runs list, stepper, per-state actions, typed-confirmation deletion flow.

## Ports without real adapters (blocked on D-009 / D-010 / schema lock)

`ArchiveRepository`, `DatabaseExporter`, `BackupSource`, `RestoreExecutor`, `DeletionExecutor`. In-memory fakes in `testing/`.
Long-running backups must be run from a job (not an HTTP request); see `INTEGRATION_NOTES.md`.

## Not implemented

R-6 (`GET /me/archive/{yearId}/…` mirrors) — owned jointly with the modules that own the mirrored content; the **files** part of
the rule (historical membership + approved account) is already enforced in `files/domain/access.ts`.
