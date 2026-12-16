# Shared contract / port proposals (nothing in `src/shared/contracts/**` was edited)

| #   | Proposal                                                                                                   | Why                                                                      | Module-local stopgap                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| C-1 | `LessonResource.id` (branded `LessonResourceId`).                                                          | Resources are addressed by `position`.                                   | position-addressed delete, renumbering                                                              |
| C-2 | `ClassroomPort.getSubject(id)` and `listSubjects(year)`.                                                   | Server-side subject↔year consistency and subject pickers.                | `SubjectDirectoryPort` in `learning/ports/deps.ts` (structurally satisfiable by Member 2's adapter) |
| C-3 | `DirectoryPort.displayNames(ids)` and a year member picker (`listMembers(year)`).                          | Names in staff views and note sharing (D-026: safe display fields only). | optional `directory` deps; UI falls back to an id fragment / "list unavailable"                     |
| C-4 | Domain event `submission.created { submissionId, assignmentId, studentId, versionNo, isLate }` (ids only). | Catalog L-7 "emits submission event".                                    | none — no event emitted (U-12)                                                                      |
| C-5 | `StudentGrade` projection without `gradedBy`.                                                              | Students must not learn grader identity.                                 | `StudentGradeView` in `learning/services/grades.ts`                                                 |
| C-6 | `ClassroomPort.wasMember` → membership interval `{from,to}`.                                               | D-028 precise historical eligibility.                                    | boolean approximation (U-05)                                                                        |
| C-7 | Optional `AuditEventInput.outcome`/`reason` usage guidance for fail-closed writes.                         | Atomic state+audit.                                                      | audit after write, fail closed (U-09)                                                               |

No new permission keys, audit actions or error codes are required. Permission keys used: `lessons.manage`,
`assignments.manage`, `submissions.view_all`, `grades.manage`, `grades.release`. Audit actions used (all in the catalog):
`lesson.published`, `lesson.unpublished`, `assignment.published`, `assignment.closed`, `assignment.reopened`,
`grade.created`, `grade.changed`, `grade.released`, `submissions.exported`, `note.shared`, `note.share_revoked`,
`note.visibility_changed`. Events emitted: `assignment.published`, `grade.released` (ids only).
