# Part C decisions (made without asking, per the brief)

## C1 learning

- **Write paths.** Lessons, resources, assignments: caller's user-scoped client; RLS + triggers are the authority. Submissions and grades:
  no client write grant; `ops.learning_*` (service role) with the database clock.
- **Private teacher fields** (`grade_revisions.reason`, `graded_by`, `grades.released_by`) and replay data have no column grant; graders read
  them via `public.learning_grade_private()`.
- **`submission_files` table** instead of the proposed `file_ids uuid[]` (real FK to `files`, added in 0021).
- **`assignment.due_soon`** has no `DomainEvent` type (contracts frozen) -> background job `learning.assignment_due_soon`.
- Submission version cap 10 (U-03), enforced by the service only. Staff display names stay short-id fallback.

## C2 notes

- **Visibility** `private | shared | class`. Reads only through `private.note_can_read`; there is NO role-based read path (Owner/admin read
  nothing, D-016). Archived year: historical members keep read access, nothing is writable.
- **Sharing** needs recipients to be approved CURRENT members of the active year; cross-user lookups use the definer function
  `public.notes_share_candidates` (classroom RLS would fail closed). Max 50 recipients, 10 attachments per note.
- **Atomic save**: `public.notes_save` (security invoker) writes the row and the share list in one transaction.
- **Attachments** are plain `file_id` rows in `note_attachments`; the FK to `files` is in the NEW migration 0022 (0021 untouched).
  A trigger requires: file owned by the attacher, not deleted, purpose `note_attachment`, same year (or no year), and a **private file cannot
  be attached to a shared/class note** (otherwise sharing the note would silently leak it).
- **Reference read** `note_attachment`: `ops.notes_file_readable` mirrors note read rights; revoked when the attachment is removed or the note deleted.
- **`/api/v1/attachments`**: the notes and learning UI components call it but nothing mounted it (the unified table in D-V2-004 was never built).
  Decision: mount it as a thin router over the module services — note: full; lesson / submission_version: list only; assignment: empty;
  message: refused. Learning file links keep their own endpoints.

## C3 archive

- **D-009 backup destination:** recommended option B (independent storage + second Drive location, restore into a scratch project).
  Needs Owner approval and real storage; until then fail closed. **D-010 deletion style:** recommended B (two-step: Owner approval valid at most
  7 days, then execute). **D-033 retention:** recommended A = 2 calendar months UTC from the LATER of verification pass and restore-test pass;
  a later failed check puts retention on `held`; audit is kept indefinitely. All three are implemented as documented defaults in SQL and domain code.
- **Archive tables are server-only** (no grants, no policies, in `SERVER_ONLY_TABLES` and the 001 allow-list). All access is `ops.archive_*`
  (service_role only). Who may call a step (`archive.view` / `archive.operate` / `archive.approve_deletion`, plus recent re-auth) is decided by
  the service/route layer; `ops.archive_year` checks `years.archive` itself.
- **No year-freeze trigger on archive tables** on purpose: they describe a year after it is archived.
- **`ops.archive_year`**: one transaction — snapshot (everyone who was a member, plus owner/senior admin/admin with their effective permissions) BEFORE the
  freeze, set the year archived, create the run `frozen`, audit `year.archived` + `archive.frozen`. Memberships are not ended (historical read window needs them).
  The route (Owner only, re-auth) publishes `year.archived` after success; schedule already subscribes and cancels reminders.
- **Defence in depth in SQL:** run transitions form the documented state machine with compare-and-set; evidence rows are immutable and stamped with the
  database clock; retention cannot be shorter than the policy or start at the wrong moment; `retention_expired`/`deletion_approved` cannot happen
  before the clock or while held; only the Owner can approve/execute; `deleted` needs an executed approval; nothing can be deleted from these tables.
- **Permanent deletion is never a job (INV-11).** Only `archive.sweep_retention` and `archive.expire_approvals` exist (they move labels back in line with
  the clock). The job service type excludes deletion methods; tests prove it. Execution itself is a fail-closed stub.
- **Backup preflight:** `backupReadiness` is checked before any state change so a disconnected store never leaves a run half-way.

## C4 chat

- Chat access in an archived year was already correct (`private.can_access_conversation`); pgTAP 019 now proves it via `ops.archive_year`.
  Private chats follow the same member window (the member's own membership end), subject chats additionally the enrolment end.
- **Sender deletes keep no revision.** Today `ops.edit_message` writes `message_revisions`, but `ops.soft_delete_message` only tombstones the
  body (`[deleted]`, `deleted_by`) and removes attachment links; the previous body is NOT kept (SCHEMA_PROPOSAL item 3 stays an open Owner decision). Chat code was not changed.
