# Classora v1 canonical reconciliation

**Purpose:** Resolve cross-package naming and ownership conflicts so coding can start without each Claude account inventing its own schema.

## Canonical source of truth

- Account 1 documents are the master baseline for architecture, schema, API envelope, permission catalog, RLS design and shared contracts.
- The Owner-approved decision record overrides any conflicting proposal.
- Member 2–5 documents supply module-specific behavior and test cases only when compatible with the master baseline.

## Canonical database naming

Use Account 1 `DATABASE_SCHEMA.md` names. Do not create parallel tables just because a member proposal uses another name.

| Domain         | Canonical v1 names / treatment                                                                                                                                                  | Non-canonical proposal handling                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity       | `profiles`, `permission_catalog`, `role_permissions`, `admin_permission_grants`, `account_approvals`, `system_state`, `audit_events`                                            | Do not add `account_access`, `account_events` or duplicate membership/audit sources without Member 1 approval.                                                                                               |
| Classroom      | `classrooms`, `academic_years`, `academic_year_memberships`, `academic_year_member_snapshots`, `subjects`, `subject_enrollments`                                                | Subjects belong to an academic year. Use explicit enrollment and bulk enroll-all action.                                                                                                                     |
| Learning       | Account 1's `lessons`, `lesson_resources`, `assignments`, `submissions`, `submission_versions`, `submission_version_files`, `grades`, `grade_revisions`, `notes`, `note_shares` | Assignment resources use the master resource model unless Member 1 approves a specific distinct entity. Reopen actions must be represented in the master audit/event model; no parallel ad hoc audit log.    |
| Files          | `folders`, `files`, `file_versions`, `drive_objects`, `upload_sessions`, `file_permissions`                                                                                     | Member 4 names such as `file_folders`, `file_storage_refs`, `file_upload_sessions` map to canonical tables; do not create duplicates.                                                                        |
| Communication  | `conversations`, `conversation_user_state`, `messages`, `message_revisions`, `message_attachments`                                                                              | No separate participant model for class/subject chats if access derives from year membership/enrollment as specified in Account 1. Private chat is one pair per academic year.                               |
| Schedule       | `events`, `event_participants`, `reminders`, `notifications`, `notification_preferences`                                                                                        | Do not add `event_reminders` or separate notification outbox tables unless Member 1 approves after scheduler decision.                                                                                       |
| Archive/backup | Account 1's `archive_runs`, `backup_runs`, `backup_verifications`, `restore_tests`, `archive_retention`, `deletion_approvals`                                                   | Member 4's `academic_year_archives`, `backup_artifacts`, `retention_clocks`, `archive_deletion_requests/steps`, `job_runs` are design inputs, not additional canonical tables. Map behavior to master model. |

## Shared contracts and security

- Use Account 1 `SHARED_CONTRACTS.md` as the one source for branded IDs, `AuthContext`, role/status/permission values, `ClassroomPort`, service results and cross-module contracts.
- Use Account 1 `API_CONTRACTS.md` for response envelope, error codes, pagination, idempotency and API conventions.
- Use Account 1 `PERMISSION_MATRIX.md` and `RLS_POLICY_DESIGN.md` for access control. Server authorization and RLS are both required. UI visibility is never security.
- Module-to-module imports go only through each module's public `index.ts`; no direct access to another module's internal tables or repository.
- File references from learning/notes/chat must go through the shared `FileReferenceResolver`/module ports; the files module must not import those modules.

## Approved behavioral reconciliation

- Initial Owner bootstrap: one-time operator-run function after registration + confirmed email; no public bootstrap route.
- Owner is exactly one. Owner appoints Senior Admin. Owner/Senior Admin with `roles.appoint_admin` can appoint Admin; no Senior Admin appointment of Owner/Senior Admin.
- Permission grantor can delegate only permissions they themselves hold; Admin cannot delegate; no subject-scoped grants.
- Library re-upload creates immutable file version. Folder inheritance only when enabled; private files excluded and need explicit file share.
- Subject groups use explicit subject enrollment; bulk enrollment action exists.
- Private conversation is unique per pair per academic year.
- Late submissions accepted and flagged; resubmission while assignment open; after grade release a new version requires reopening. No individual extensions.
- Grade belongs to a submission version; revisions append-only; release explicit; student sees released grades only; effective grade = latest graded version.
- Notes have one owner; private, named-user read-only or class/year read-only; no co-editing; Admins do not gain private-note access by role alone.
- Message sender can edit within 15 minutes; revisions server-only. Sender can soft-delete. Moderators may delete class/subject messages only, never private messages.
- Owner alone archives an active year. Senior Admin can perform backup/verification only if granted. Archive freezes year data. Former member sees only eligible own historical-year content; Admin sees archive metadata only. No misconduct exception in v1.
- Classroom timezone is `Asia/Yangon`; persist UTC instants.

## Integration guardrails

- Account 1 alone creates and orders SQL migrations. Other accounts may provide migration-independent typed contracts or SQL review notes, but must not output executable migration files.
- No member may modify files owned by another member or shared foundation files without an explicit request from Account 1.
- No member may add a new npm package without stating why, checking compatibility and asking for approval in the handoff.
- Keep Google Drive integration unconfigured and disabled until OAuth is set up. Never hard-code or fabricate credentials.
- Use in-app notifications only. Do not implement email/push delivery.
- No production secrets; `.env.example` contains names and safe placeholders only.
- No deployment or production SQL execution. Provide local setup and test instructions.
