# API proposals (additions/clarifications to the Account-1 catalog)

No unlisted endpoint was added. The handlers in `src/modules/{learning,notes,administration/learning}/http/handlers.ts` implement
catalog rows L-1…L-12, N-1…N-3 and A-1 (learning cards only). Differences that need Member 1's acceptance:

1. **L-9** `GET /assignments/{id}/submissions` gains an optional query filter `studentId` (review screen). Responses contain
   `Submission` objects with `versions` populated. Page size default 30 (max 100).
2. **L-8** `GET /assignments/{id}/submission` returns `{ submission, window, grades }` — `grades` is the student's **released**
   grades (`StudentGradeView[]`, no grader identity). Additive field.
3. **L-6 `/reopen`** accepts an optional body `{ "dueAt": Instant | null }`; valid only from `closed`; sets the lock-release marker (U-01).
4. **L-4** `DELETE /lessons/{id}/resources?position=N` — the shared `LessonResource` has no id, so `position` is the address.
   Remaining resources are renumbered. Proposal: add `id` to `LessonResource`.
5. **L-7** requires the `Idempotency-Key` header (UUID). Status: `201` for a new version, `200` for an idempotent replay.
   Body limit raised to 256 KB (50 000 Burmese characters ≈ 150 KB UTF-8).
6. **A-1** `GET /admin/dashboard?yearId=` — only the learning cards exist; each card is `null` when the caller lacks the governing
   permission; the response contains aggregates only.
7. **Query names** follow the catalog (`yearId`, `subjectId`); `N-1` adds `scope=mine|shared|class` (default `mine`).
8. **Error mapping.** Only shared `ErrorCode`s are returned. Domain reasons travel in `details[].issue`
   (`past_due`, `assignment_closed`, `resubmission_locked`, `max_versions_reached`, `stale_version`, `stale_revision`,
   `self_grading_forbidden`, `revision_reason_required`, `score_out_of_range`, `max_score_frozen`, `lesson_in_use`, …).
   Proposal: register these as documented issue codes.
9. **Grading queue** is a service function and page (`/admin/learning/grading-queue`), **not** an HTTP endpoint.
