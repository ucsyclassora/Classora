# Part C progress (C1 learning, C2 notes, C3 archive, C4 chat archived window)

Baseline: `Classora-MERGED-A-B1-C1-verified.zip` (A schedule, B1 files, C1 learning already merged — not redone).

## Verified in this session (command and result in MERGE_NOTES (g))

| Area                    | Verified                                                                                                                                                                                                                                    | NOT verified                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| C2 notes                | migration 0019 + 0022 and pgTAP 017 (50 assertions) on local PostgreSQL 16; adapter and service unit tests (fake client)                                                                                                                    | adapters against PostgREST / live Supabase; pages in a browser; Playwright |
| Learning file resolvers | `lesson_resource`, `submission_version` resolvers over `ops.learning_file_readable` (pgTAP 017 covers the SQL); unit tests                                                                                                                  | download of a learning file end to end (needs Drive, see below)            |
| C3 archive              | migration 0020 and pgTAP 018 (76 assertions): `ops.archive_year`, state machine, evidence immutability, retention window, Owner-only approve/execute, hold; adapter / year-archive / job / service tests; 9 archive API paths + C-4 mounted | everything that needs real storage (below); live Supabase; browser         |
| C4 chat window          | pgTAP 019 (20 assertions): archived year read window for class, subject and private chats; no send/edit/delete                                                                                                                              | —                                                                          |

## NOT working end to end (honest list)

- **Drive is not connected** (`createDisabledDriveGateway`). Because of that these fail closed with `SERVICE_UNAVAILABLE drive.not_connected`
  and were NOT exercised against real storage: database export upload, backup verification against stored objects, scratch restore,
  permanent-deletion EXECUTION, and any file upload (notes / lessons / submissions). `POST /archive/runs/{id}/backup` therefore
  answers 503 without changing the run. Ports waiting for real adapters: `DatabaseExporter`, `RestoreExecutor`,
  `DeletionExecutor.execute`, backup `DriveGateway` (all `// MERGE(Part A)` in `src/modules/archive-server/server.ts`).
- `assignment_resource` has no storage (no table links a file to an assignment): its resolver grants nothing.
- No UI button to archive a year (API only: `POST /api/v1/academic-years/{yearId}/archive`). `/me/archive/...` (R-6) not implemented.
- Attaching lesson/assignment files through `AttachmentField`: not supported (lesson files go through `/api/v1/lessons/{id}/resources`);
  `/api/v1/attachments` is full for notes, read-only for lesson/submission files, empty for assignments, refuses messages.
- Not run: live Supabase, PostgREST, Playwright, real Google OAuth.
