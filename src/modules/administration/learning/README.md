# `administration/learning` (Member 3)

Admin views over learning data. Public API: `@/modules/administration` (barrel, see OPEN_ITEMS U-07).

- `createAdminLearningService`: **dashboard** (lesson/assignment counts, submission progress, grading counts) and **grading
  queue** (latest versions that are ungraded / graded-not-released / resubmitted-after-grading). Aggregates and ids only —
  no submission content. Each dashboard card is returned only if the caller holds the governing permission
  (`lessons.manage`, `assignments.manage`, `submissions.view_all`, `grades.manage`/`grades.release`).
- Uses the learning module's request-scoped dependencies (`LearningStatsReader`, `ClassroomPort`) — one registration.
- HTTP adapter for catalog A-1 in `http/handlers.ts` (not mounted). Pages: `/admin/learning`, `/admin/learning/grading-queue`
  (lesson/assignment/grade management pages live under `src/app/admin/learning/*`).
- Not implemented: member-management/approval screens (Member 2), notes moderation (no permission, D-016).
