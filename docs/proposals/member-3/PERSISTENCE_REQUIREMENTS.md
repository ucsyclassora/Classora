# Persistence requirements and schema proposal (PROPOSAL ONLY — no migration was created)

Migrations 001–008 are the only applied schema. Learning and notes have **no tables yet**. Member 3 did not create,
edit or run any migration. This file tells Member 1 what the repository interfaces in
`src/modules/learning/ports/repositories.ts` and `src/modules/notes/ports/index.ts` require. Table/column names follow the
snake_case ↔ camelCase mapping of the shared contracts and may be renamed by Member 1.

## Proposed tables (names are proposals)

| Table                 | Backs                        | Key columns (beyond id, created_at, updated_at)                                                                                                                                                                                   |
| --------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lessons`             | `LessonRepository`           | `academic_year_id`, `subject_id`, `title`, `body`, `status` (`draft`/`published`), `published_at`, `created_by`, `deleted_at`                                                                                                     |
| `lesson_resources`    | `LessonRecord.resources`     | `lesson_id`, `position` (unique per lesson), `kind` (`file`/`url`), `file_id`, `url`, `title`                                                                                                                                     |
| `assignments`         | `AssignmentRepository`       | `academic_year_id`, `subject_id`, `lesson_id`, `title`, `instructions`, `due_at`, `max_score numeric(7,2)`, `status`, `late_policy`, `created_by`, `reopened_at`                                                                  |
| `submissions`         | `SubmissionHeader`           | `assignment_id`, `student_id`, `academic_year_id`, `subject_id`, `latest_version_no`; **unique (assignment_id, student_id)**                                                                                                      |
| `submission_versions` | `SubmissionVersionRecord`    | `submission_id`, `version_no`, `body`, `file_ids uuid[]`, `submitted_at` (server clock), `is_late`, `idempotency_key`, `request_fingerprint`; **unique (submission_id, version_no)**; **unique (submission_id, idempotency_key)** |
| `grades`              | `GradeRecord`                | `submission_version_id` **unique**, `submission_id`, `assignment_id`, `academic_year_id`, `student_id`, `version_no`, `released_revision_no`, `released_at`, `released_by`                                                        |
| `grade_revisions`     | `GradeRevisionRecord`        | `grade_id`, `revision_no` (unique per grade), `score numeric(7,2)`, `max_score numeric(7,2)`, `feedback`, `reason`, `graded_by`, `graded_at`                                                                                      |
| `notes`               | `NoteRepository`             | `owner_id`, `academic_year_id`, `subject_id`, `title`, `body`, `visibility`, `deleted_at`                                                                                                                                         |
| `note_shares`         | `NoteRecord.note.sharedWith` | `note_id`, `user_id`; unique (note_id, user_id)                                                                                                                                                                                   |

## Invariants the adapter must enforce (the services rely on them)

1. **Versions are immutable.** `submission_versions` and `grade_revisions` get no UPDATE/DELETE grant or policy for any
   application role; a trigger should reject updates as a second line of defence.
2. **Atomic append.** `appendVersion` must insert the header (if missing) and the version in one statement/transaction and
   fail with `stale` when the stored latest `version_no` differs from `expectedLatestVersionNo` (unique constraint +
   `SELECT … FOR UPDATE`, or an `INSERT … WHERE latest_version_no = $expected`). Same for `appendRevision` and `release`.
3. **State + audit in one transaction** for `lesson.published/unpublished`, `assignment.published/closed/reopened`,
   `grade.created/changed/released`, `note.*` (use the platform audit function inside the same RPC/transaction). Today the
   services write audit after the state change and fail closed.
4. **Timestamps from the database/server clock only** (`submitted_at`, `is_late` computed from `due_at` at insert time).
5. **RLS** (user-scoped client, never service-role): students read/insert only their own submission rows; read only
   **released** grade revisions; staff policies keyed to the permission keys `lessons.manage`, `assignments.manage`,
   `submissions.view_all`, `grades.manage`, `grades.release`; **no policy may let any role read another user's
   `notes`/`note_shares` except owner, named recipient (`shared`) or current year member (`class`)** — in particular no
   admin/owner bypass. Archived years: no write policies.
6. `numeric(7,2)` for scores; `max_score` copied into each revision (snapshot).
7. `lesson_resources.url` must be re-validated by a CHECK (`https://`, no credentials) in addition to the service check.
8. Idempotency: either keep `idempotency_key` + `request_fingerprint` on `submission_versions` (as the repository contract
   assumes) or wrap `submit` with the platform idempotency store.
9. Indexes for the keyset pagination used by the services: `(academic_year_id, created_at desc, id desc)` on lessons and
   assignments; `(assignment_id, …)` on submissions; `(owner_id, academic_year_id, created_at desc, id desc)` on notes.
