# Integration notes for Member 1 (composition root)

## 1. Register dependencies (one place, e.g. `src/instrumentation.ts` or a server-only composition file)

Until these factories are registered every page, Server Action and API handler of Member 3 answers `SERVICE_UNAVAILABLE`
("not connected yet"). There is deliberately **no fallback to in-memory storage**.

```ts
import { registerLearningDeps, DEFAULT_LEARNING_POLICY } from '@/modules/learning';
import { registerNotesDeps } from '@/modules/notes';

registerLearningDeps(async ({ authz }) => ({
  lessons,
  assignments,
  submissions,
  grades,
  stats, // Supabase adapters over the USER-scoped client (RLS applies)
  classroom, // Member 2 ClassroomPort
  subjects, // SubjectDirectoryPort (proposal C-2)
  files, // Member 4 FilesPort
  authz, // only assertYearWritable is used
  audit,
  events, // platform AuditService / EventBus
  directory, // optional DirectoryPort (proposal C-3)
  policy: DEFAULT_LEARNING_POLICY,
  now: () => new Date(),
  newId: () => crypto.randomUUID(),
}));
registerNotesDeps(async ({ authz }) => ({
  notes,
  classroom,
  subjects,
  authz,
  audit,
  directory,
  now,
  newId,
}));
```

`registerLearningDeps` also feeds learning administration (dashboard, grading queue); there is no separate registration.

## 2. Navigation items to wire (Member 1 owns AppShell/global nav — not changed here)

| Label (en / my)                   | Route             | Visible when                                                                                                   |
| --------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------- |
| Lessons / သင်ခန်းစာများ             | `/lessons`        | approved member                                                                                                |
| Assignments / အိမ်စာများ            | `/assignments`    | approved member                                                                                                |
| Notes / မှတ်စုများ                   | `/notes`          | approved member                                                                                                |
| Learning admin / သင်ကြားရေး စီမံခန့်ခွဲမှု | `/admin/learning` | holds any of `lessons.manage`, `assignments.manage`, `submissions.view_all`, `grades.manage`, `grades.release` |

Hiding a nav item is a convenience only; each page and service re-checks permissions server-side.

## 3. Routes added (all in Member 3's owned route folders)

`/lessons`, `/lessons/[lessonId]`, `/assignments`, `/assignments/[assignmentId]`, `/notes`, `/notes/new`, `/notes/[noteId]`,
`/admin/learning`, `/admin/learning/lessons`, `…/lessons/new`, `…/lessons/[lessonId]`, `/admin/learning/assignments`,
`…/assignments/new`, `…/assignments/[assignmentId]`, `…/assignments/[assignmentId]/submissions` (`?student=<id>` = review/grade),
`/admin/learning/grading-queue`. Query `?yearId=` selects a past (read-only) year; default is the active year.
Server Actions: `src/app/assignments/actions.ts`, `src/app/notes/actions.ts`, `src/app/admin/learning/actions.ts`.

## 4. Mount the HTTP adapters (Member 1 owns `src/app/api/**`)

Handlers are ready-made `(ApiContext) => Promise<Result<ApiOk<T>>>`; wrap with `withApi`. Path ids are read from the URL.

| Catalog | File to create                                                   | Export                                                                                         |
| ------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| L-1     | `api/v1/lessons/route.ts`                                        | `GET = withApi(learningHandlers.listLessons)`, `POST = withApi(learningHandlers.createLesson)` |
| L-1/L-2 | `api/v1/lessons/[id]/route.ts`                                   | `GET getLesson`, `PATCH updateLesson`, `DELETE deleteLesson`                                   |
| L-3     | `api/v1/lessons/[id]/publish/route.ts`, `…/unpublish/route.ts`   | `POST publishLesson` / `unpublishLesson`                                                       |
| L-4     | `api/v1/lessons/[id]/resources/route.ts`                         | `POST addLessonResource`, `DELETE removeLessonResource`                                        |
| L-5     | `api/v1/assignments/route.ts` / `[id]/route.ts`                  | `GET listAssignments`, `POST createAssignment` / `GET getAssignment`, `PATCH updateAssignment` |
| L-6     | `api/v1/assignments/[id]/{publish,close,reopen}/route.ts`        | `POST publishAssignment` / `closeAssignment` / `reopenAssignment`                              |
| L-7     | `api/v1/assignments/[id]/submission/versions/route.ts`           | `POST submitVersion`                                                                           |
| L-8     | `api/v1/assignments/[id]/submission/route.ts`                    | `GET getMySubmission`                                                                          |
| L-9     | `api/v1/assignments/[id]/submissions/route.ts`                   | `GET listSubmissions`                                                                          |
| L-10    | `api/v1/submission-versions/[id]/grade/route.ts`                 | `PUT setGrade`                                                                                 |
| L-11    | `api/v1/grades/[id]/release/route.ts`                            | `POST releaseGrade`                                                                            |
| L-12    | `api/v1/grades/[id]/revisions/route.ts`                          | `GET listGradeRevisions`                                                                       |
| N-1…3   | `api/v1/notes/route.ts`, `[id]/route.ts`, `[id]/shares/route.ts` | `notesHandlers.{listNotes,createNote,getNote,updateNote,deleteNote,putNoteShares}`             |
| A-1     | `api/v1/admin/dashboard/route.ts`                                | `GET = withApi(adminLearningHandlers.dashboard)` (import from `@/modules/administration`)      |

Each route file needs `export const dynamic = 'force-dynamic';`. Idempotency-Key is required on L-7.

## 5. Ports Member 3 consumes

`ClassroomPort` (Member 2), `FilesPort` (Member 4), `AuditService`, `EventBus`, `AuthorizationService.assertYearWritable`
(platform), plus the proposed `SubjectDirectoryPort`, `DirectoryPort`, `MemberDirectoryPort` (see CONTRACT_PROPOSALS.md).

## 6. Events published

`assignment.published` (on first publish only) and `grade.released` (ids only, once per release). For Member 5.

## 7. Dependencies requested

None. No package, lockfile, tsconfig or tooling file was edited.
