# AUDIT_AND_RETENTION_POLICY.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/AUDIT_AND_RETENTION_POLICY.md` · Git: `docs/architecture/AUDIT_AND_RETENTION_POLICY.md`
> Version 0.1 · 2026-12-10

Legend: **[C]** confirmed · **[R]** recommendation · **[D]** decision needed.

## 1. Audit principles
1. **[C]** Sensitive role, permission, approval, archive, backup, restore, sharing and deletion operations are audited.
2. **[R]** One history source: `audit_events` (append-only). The audit row is written **in the same transaction** as the change by the `ops` function or trigger, so a change cannot commit without its audit row.
3. **[R]** Denied attempts on protected admin actions are also recorded (`outcome='denied'`) — they are the early-warning signal for privilege-escalation attempts. Rate-limit denied-event writes to avoid log flooding.
4. **[R]** Audit metadata is **redacted by design**: ids, status transitions, counts, hashes — never message/note bodies, file contents, passwords, tokens, Drive IDs, upload URIs, or emails (use user ids).
5. **[R]** Audit rows are readable only with `audit.view`; no role can update/delete them (privileges revoked + trigger). Rows outlive the content they describe.
6. **[R]** Optional tamper evidence: per-row hash chain (`prev_hash`, `row_hash`) verified by a periodic job [D-034].
7. **Limitation (state it to stakeholders):** actions performed directly in the Supabase dashboard/SQL editor or by a DB superuser bypass application audit. Mitigations: operational runbook that requires a manual log entry (kept in `docs/runbooks/dashboard-actions.md` outside the DB), Supabase platform logs, and minimal number of people with dashboard access.

## 2. Audit event catalog (action keys) [R]
`<module>.<entity>.<verb>` — actor, target, `metadata` fields in brackets.

| Area | Action keys | Metadata (no secrets) |
|---|---|---|
| Identity | `identity.registration.created` (system), `account.approved`, `account.rejected`, `account.suspended`, `account.reactivated`, `account.disabled`, `account.anonymized` | `{from, to, reason}` |
| Roles/permissions | `role.changed`, `admin.permission.granted`, `admin.permission.revoked`, `ownership.bootstrapped`, `ownership.transferred` | `{from_role, to_role}` / `{permission_key}` |
| Denials | `authz.denied.role_change`, `authz.denied.permission_grant`, `authz.denied.owner_protection` | `{attempted, reason_code}` |
| Auth security | `auth.logout_all`, `auth.password_reset_requested` (system), `auth.mfa.enrolled` | `{}` |
| Classroom | `classroom.settings.updated`, `year.created`, `year.activated`, `year.archived`, `membership.added`, `membership.ended`, `subject.created/updated`, `enrollment.changed` | ids, `{from,to}` |
| Learning | `lesson.published/unpublished`, `assignment.published/closed/reopened`, `grade.created`, `grade.changed`, `grade.released`, `submissions.exported` | ids, `{score_from, score_to, revision_no}` |
| Notes | `note.shared`, `note.share_revoked`, `note.visibility_changed` | `{from,to,count}` |
| Files | `file.shared/unshared`, `file.visibility_changed`, `file.moderated_removed`, `file.deleted`, `drive.connected`, `drive.disconnected`, `drive.token_refresh_failed`, `file.admin_only_read` [D-034] | ids, `{size_bytes}` |
| Chat | `message.moderated_deleted` (class/subject only) | `{conversation_id, message_id}` — **no body** |
| Schedule/notify | `event.cancelled`, `announcement.sent` | ids |
| Archive | `archive.frozen`, `archive.backup.started/completed/failed`, `archive.verification.passed/failed`, `archive.restore_test.passed/failed`, `archive.retention.started`, `archive.retention.expired`, `archive.deletion.requested/approved/executed/cancelled/expired` | manifest hashes, counts, ids |
| System | `job.dead_lettered`, `audit.chain_verification_failed` | job id |

## 3. Archive lifecycle (state machine) [C]
```mermaid
stateDiagram-v2
  [*] --> active
  active --> archived: Owner archives year (freeze: read-only for all)
  state archived {
    [*] --> frozen
    frozen --> backing_up: archive.operate
    backing_up --> verifying: DB + Drive backups completed
    backing_up --> failed: backup error
    verifying --> restore_testing: verification PASSED
    verifying --> failed: verification FAILED (no clock)
    restore_testing --> retention_pending: restore test PASSED
    restore_testing --> failed: restore test FAILED (no clock)
    retention_pending --> retention_running: ops.start_retention (clock = later of the two passes)
    retention_running --> retention_expired: now >= started_at + 2 months (state label only)
    retention_expired --> deletion_requested: archive.operate requests
    deletion_requested --> deletion_approved: Owner + fresh re-auth
    deletion_approved --> deleted: Owner executes (audited)
    failed --> backing_up: new backup run (clock stays unstarted)
  }
```
**Rules.**
1. **[C]** The 2-month clock begins only when, for the *same* backup run, (a) both database and Drive backups are `completed`, (b) a verification is `passed`, **and** (c) a restore test is `passed`. `started_at = greatest(verified_at, tested_at)`.
2. **[C]** Any `failed` verification/restore test ⇒ no clock. A re-run creates a new backup run; the clock (if it had started on an earlier valid run) is **not** extended or silently replaced — D-033 asks the Owner whether a later failed re-verification should pause/hold the clock (`held`).
3. **[C]** `retention_expired` changes eligibility only. No job, cron, trigger, or admin function deletes data on expiry.
4. **[R]** "2 months" = two calendar months from `started_at`, evaluated in UTC (D-033).
5. **[R]** The freeze happens **before** backup so the backup captures a consistent, immutable year.
6. **[R]** Evidence retained permanently: backup manifests (hash, counts, bytes), verification `checks`, restore-test `evidence` + hash, approval evidence, execution record.

## 4. Backup, verification, restore-test requirements [R] (design for Member 4; destination D-009)
| Step | Minimum content | Pass criterion |
|---|---|---|
| Database backup | All rows of year-scoped tables + related profiles/membership/snapshot rows, as a logical export; manifest with per-table row counts and SHA-256 of each export file | export completes; manifest written |
| Drive backup | Every `files`/`file_versions` row of the year with a `drive_object`; copy bytes to the backup location; manifest lists file id, size, checksum | every expected file present; no skipped/errored file |
| Verification | Recompute checksums of stored backups; compare table row counts/file counts with live frozen data; confirm manifest hash | all counts and checksums match |
| Restore test | Restore the DB export into a **scratch** database/project and sample-restore Drive files into a scratch location; run integrity queries (FK consistency, counts) and open N sampled files | integrity queries pass; sampled file checksums match |
A backup stored **only** in the same Google account/Supabase project it protects is not an independent copy — D-009.

## 5. Permanent deletion protocol [C]+[R]
1. Eligibility: `archive_retention.state='expired'` and latest verification + restore test still `passed`.
2. `ops.request_deletion` records the exact **scope manifest hash** (rows + Drive objects to delete).
3. Owner approves with **fresh re-authentication** (+ MFA if D-008 adopts it) and a typed confirmation; approval evidence stored; approval valid for N days (proposal: 7).
4. `ops.execute_deletion` re-checks eligibility and that the scope hash is unchanged; deletes in batches; writes an audit event per batch and a final summary; **never callable from a scheduler**.
5. Optional two-step (tombstone → purge after grace) — D-010.
6. After deletion, audit rows and archive/backup/approval history remain (REQ-047).

## 6. Data retention by entity [R]
| Entity | Active retention | After year archive | Deletion path |
|---|---|---|---|
| `audit_events` | indefinite (security log) | unchanged | none in v1; any future purge needs Owner-approved policy [D-033] |
| Profiles of approved users | while account exists | kept (needed for history) | anonymize instead of hard delete [D-029] |
| Rejected/suspended/disabled accounts | see D-029 | — | per D-029 |
| Messages, notes, submissions, grades, lessons, events | active year | read-only | only via Owner-approved year deletion |
| Files (metadata + Drive bytes) | active year | read-only | same; Drive bytes deleted via `execute_deletion` |
| Avatars (year-independent) | while account active | not archived with a year | on account anonymization |
| Notifications / reminders | 90 days after read/expiry proposal | purged by job (not a "year" deletion) | cleanup job — low-risk, documented [D-024] |
| Idempotency keys, completed jobs, expired upload sessions | days | — | cleanup job |
| Backup manifests, verification/restore evidence, deletion approvals | permanent | permanent | none |
| Private chats/notes in archived year | follow year lifecycle | read-only to owner/participants only | year deletion only |

## 7. Account-data retention options (summary; decision D-029)
- **Rejected:** (A) keep row, block; purge after N days if no appeal; (B) keep indefinitely; (C) delete immediately. Recommend A with N = 90.
- **Suspended/Disabled:** keep all data and history; restrict access. Reactivation restores access.
- **Deleted ("right to leave"):** recommend **anonymization** (name → "Former member", avatar removed, auth user disabled/email released) rather than hard delete, because grades, submissions, and messages are part of other users' history and the archive. Hard delete requires Owner approval and an explicit design for dependent rows.

## 8. Logging vs auditing
Application/operational logs (debug, errors) are not audit records: they are short-lived, redacted, may be sampled, and live in the hosting/monitoring tool. Never put message/note content, tokens or Drive IDs in them. Error-reporting tools must run with PII scrubbing on (verify when the vendor is chosen).
