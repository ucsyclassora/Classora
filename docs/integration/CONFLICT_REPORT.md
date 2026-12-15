# CONFLICT_REPORT

## File conflicts
None. Members only add files; no overlapping paths (except the empty `src/modules/.gitkeep`, and the `.git` directories shipped by Members 3 and 5, which were excluded).

## Version-base mismatch (not a file conflict)
Members were built on Foundation v0.1.0, the baseline is v0.1.1-stabilized (18 modified + 12 added files). Because members changed no Foundation file, nothing to merge; all members' tests still pass on the stabilized baseline in the local harness.

## Contract / type conflicts
No duplicate or renamed shared identifiers were found (ids imported from `@/shared/contracts` everywhere; boundary check OK for 403 files).
Conflicts with the **new Drive policy** (resolved compatibly, flagged):
1. Shared `InitUploadRequest` is strict and has no privacy field -> module-local `InitUploadWithPrivacyRequest` (no shared change). Decision: keep local or promote.
2. `visibility:'private'` is used by `submission`/`message_attachment` as "reference-only", which cannot mean "personal storage" -> storage keyed on `privacy`, not visibility (assumption A-2).
3. `FILE_PURPOSES` has no personal study-file purpose -> only `note_attachment` may be personal (A-1).
4. Single `DriveConnectionStore.getActive()` / single gateway (Member 4 design) -> scoped store + router (legacy `getActive()` kept as Owner lookup).
5. `ClassroomPort` exposes boolean `wasMember`/`isCurrentMember`; the academic-year rule needs interval checks (not changed here).

## API conflicts
`POST /api/v1/files/uploads` now requires `privacy` (breaking). `/api/v1/drive/personal/*` is proposed but **not mounted** (handlers support `variant:'personal'`). No member route handlers are mounted under `src/app/api/v1` (only Foundation's audit-events, health, internal/jobs/run).
Announcements: Member 5 exposes only create+fan-out; the Home Page needs a read endpoint (`GET /api/v1/announcements`) that nobody owns yet.

## Database conflicts
No table-name collisions between members and migrations 001-009. Member 5's schema note says "migrations 001-008"; baseline has 009. Details and new requirements: `DATABASE_INTEGRATION_PROPOSAL.md`.

## Dependency conflicts
`@testing-library/react` undeclared; no jsdom/happy-dom; Members 2, 4, 5 each raised a Vitest/`.tsx` request (their `FOUNDATION_CHANGE_REQUEST.md` files: remember-me refresh, EventBus/RateLimiter accessors, root page/nav, extendable i18n catalogs, tsc/next-build pre-existing errors, tsconfig rewrite by `next build`, env names). **None were applied**; they are protected-area requests for Member 1. (Only the root page was edited, see Integration Report 7.)

## Unresolved decisions (Member 1 / Owner)
A-1..A-3 above; `subject_id` and Subject-level audience; `privacy` local vs shared; announcement persistence and attachments; Personal Drive root folder under `drive.file`; whether backups must include personal files with consent; test environment for `.tsx`; the Foundation change requests.
