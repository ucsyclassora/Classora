# Member 3 — Learning & Administration: handoff report

**Branch:** `feature/member-3-learning-administration` (a local git repository was initialised from the supplied Foundation
snapshot; baseline commit `7e99eb0` (byte-identical to the supplied Foundation snapshot), Member 3 commits on top; no remote, nothing pushed). **Not committed to `main`.**
**Scope:** implementation (not analysis). **Deployment / live Supabase / Google OAuth / persistence: not done and not claimed.**

## 1. Features actually implemented

- **Lessons:** create/edit/soft-delete, publish/unpublish (audited), https-link and file resources, subject/year consistency, delete blocked when an assignment links the lesson.
- **Assignments:** create/edit, publish (audited + event), close, reopen (audited), late policy `allow_flagged` (default, D-014) / `block`, frozen `maxScore` after first submission, server-derived acceptance window.
- **Submissions:** immutable numbered versions, idempotent submit (`Idempotency-Key`), server-clock lateness, version cap, resubmission lock after a released grade (until reopened), files validated through `FilesPort`, own-only reads, staff listing with audited bulk reads.
- **Grades:** one grade per version, append-only revisions (reason required to revise), exact 2-decimal bounds, self-grading forbidden, explicit release (audited + event), students see only the released revision with effective/stale flags.
- **Notes:** private / named-user read-only share / class read-only (D-016), owner-only edits, no admin read path, audited visibility/share changes.
- **Administration/learning:** permission-gated dashboard aggregates and grading queue.
- **UI:** 16 pages, EN + MY, light/dark via shared tokens, loading/empty/error/denied/success states, accessible forms; **HTTP adapters** for L-1…L-12, N-1…N-3, A-1 (unmounted); **Server Actions** for all mutations.
- **150 automated tests** (see TEST_RESULTS.md).

## 2. File paths

100 files added (including these docs and the manifest), **0 modified, 0 deleted** — full list in `CHANGED_FILES.md`. Main areas:
`src/modules/learning/**`, `src/modules/notes/**`, `src/modules/administration/**` (incl. barrel `index.ts`),
`src/app/{lessons,assignments,notes}/**`, `src/app/admin/learning/**`, `docs/proposals/member-3/**`.
Verified by `git diff`: no file under `src/shared/contracts`, `src/platform`, `supabase`, package/tooling configs,
`src/app/layout.tsx`, `src/shared/ui`, `src/shared/i18n` or `src/middleware.ts` was touched.

## 3. Shared contracts reused (unchanged)

`UserId, AcademicYearId, SubjectId, FileId, LessonId, AssignmentId, SubmissionId, SubmissionVersionId, GradeId, NoteId, Instant,
Lesson, LessonResource, Assignment, Submission, SubmissionVersion, CreateSubmissionVersion, Grade, SetGrade, Note,
NOTE_VISIBILITIES, PageQuery, ApiResponse/AppError/ErrorCode, Result helpers, AuthContext, PermissionKey, ClassroomPort, FilesPort,
AuthorizationService, AuditService/AuditEventInput, EventBus/DomainEvent` — plus platform `@/platform/authz`
(`requireApproved`, `requirePermission`), `@/platform/http` (`withApi` types, `parseJsonBody`, `parseQuery`), `@/shared/ui`, `@/shared/i18n`.

## 4. New module-local types (and why they are not shared)

`LessonRecord, AssignmentRecord, SubmissionHeader, SubmissionVersionRecord, GradeRecord, GradeRevisionRecord, NoteRecord` (persistence wrappers);
repository/stats/deps interfaces; `SubjectDirectoryPort, DirectoryPort, MemberDirectoryPort` (proposed ports);
`LessonView, AssignmentView, SubmissionReceipt, MySubmissionView, GradeRevisionView, StudentGradeView, NoteView` (service view types);
`AcceptanceWindow`; request schemas (`LessonCreate`, `AssignmentCreate`, … all `.strict()`); `ActionResult`. None duplicates a shared contract;
`StudentGradeView` exists because the shared `Grade` exposes `gradedBy` (U-02).

## 5. Proposals

`CONTRACT_PROPOSALS.md` (C-1…C-7), `API_PROPOSALS.md`, `PERSISTENCE_REQUIREMENTS.md`, `OPEN_ITEMS.md` (U-01…U-17), `INTEGRATION_NOTES.md`.
`FOUNDATION_CHANGE_REQUEST.md` was **not needed**: nothing in a protected file blocked the work.

## 6. Database tables

- **Existing (migrations 001–008) referenced:** none directly. Membership/year/enrollment facts come through `ClassroomPort`; audit through the platform `AuditService`.
- **Proposed only (not created, never queried):** `lessons, lesson_resources, assignments, submissions, submission_versions, grades, grade_revisions, notes, note_shares` — see PERSISTENCE_REQUIREMENTS.md.

## 7. Tests and command status

See TEST_RESULTS.md. In short: 254/254 tests pass under a local vitest substitute (150 are Member 3's); Foundation boundary,
migration and secret checks pass; strict `tsc` clean for Member 3 code. **`npm test`, `lint`, `format:check`, `build`, e2e and DB tests were not run.**

## 8. Routes and navigation needing Member 1 wiring

Nav entries `/lessons`, `/assignments`, `/notes`, `/admin/learning`; dependency registration (`registerLearningDeps`,
`registerNotesDeps`); mounting about 20 API route files. Details: INTEGRATION_NOTES.md.

## 9. Known gaps, blockers, what cannot be tested end-to-end

- No persistence adapters ⇒ every page/API answers `SERVICE_UNAVAILABLE` until Member 1 registers dependencies (by design).
- No file upload UI; no submission domain event; no per-student reopen; no notes moderation; student names / share picker need a directory port.
- Burmese strings are unreviewed by a native speaker. Visual/responsive behaviour was not exercised in a browser.
- `src/modules/administration/index.ts` sits outside the literal owned folder (U-07). Docs under `docs/**` are not linted.
- Audit is written after the state change and fails closed; real atomicity needs the adapter.
