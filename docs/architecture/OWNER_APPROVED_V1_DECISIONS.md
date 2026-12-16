# Classora — Owner-approved v1 decisions

**Version:** 1.0  
**Approval:** The Owner explicitly approved all recommendations in Decision Sheet 01 on 2026-12-10.

## Approved decisions

| ID    | Topic                         | Binding v1 decision                                                                                                                                                                                                                              |
| ----- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-001 | Initial Owner                 | One-time operator-run `ops.bootstrap_owner(user)` after the intended Owner registers and confirms email. No first-user-wins and no public setup endpoint.                                                                                        |
| D-006 | Appoint Admin                 | Owner and Senior Admins holding `roles.appoint_admin` may appoint Admins. Senior Admins cannot appoint Owner or Senior Admin.                                                                                                                    |
| D-007 | Admin permission delegation   | Use permission catalog and delegable subset; a grantor may grant only permissions they themselves hold; Admins cannot delegate. No subject-scoped permissions in v1.                                                                             |
| D-018 | File versioning               | New upload to an existing library file creates a new immutable version; retain old versions under archive/retention policy.                                                                                                                      |
| D-019 | Folder permission inheritance | Folder shares inherit to descendants only where inheritance is enabled; private files are never exposed by folder sharing and require explicit file sharing.                                                                                     |
| D-020 | Subjects                      | Subjects are created per academic year; next year may copy subject details.                                                                                                                                                                      |
| D-021 | Subject enrollment            | Explicit subject enrollment records; provide a bulk “enroll all year members” action.                                                                                                                                                            |
| D-022 | Private conversations         | One private conversation per user pair per academic year.                                                                                                                                                                                        |
| D-014 | Late submissions              | Allow late submissions and mark them late; resubmit while assignment is open. After grade release, new version requires reopening. No per-student extensions in v1.                                                                              |
| D-015 | Grades                        | One grade per submission version, with append-only revisions and explicit release. Student sees only released grades. Effective-grade selection is latest graded version.                                                                        |
| D-016 | Notes                         | Single owner; private, named-user read-only share, or class/year read-only share. No co-editing in v1. Admins do not automatically access private notes.                                                                                         |
| D-017 | Message edit/delete           | Sender may edit for 15 minutes; keep revisions server-only. Sender may soft-delete; moderators may delete only class/subject chat messages, not private chats.                                                                                   |
| D-023 | Archive transition            | Owner-only `active → archived` transition freezes year content. Senior Admin may operate backup/verification if granted, but cannot archive or approve deletion.                                                                                 |
| D-028 | Mid-year membership / archive | Former member retains access only to their own eligible historical-year content, not class content created after leaving. Admins see archive metadata only. Misconduct-removal exception is not implemented until a separate policy is approved. |
| D-025 | Time zone                     | Store instants in UTC; use `Asia/Yangon` as classroom display/default timezone in v1.                                                                                                                                                            |

## Confirmed invariants that remain binding

- Exactly one Owner; Owner retains ultimate authority.
- No teacher role. Roles: `owner`, `senior_admin`, `admin`, `member`. Pending/suspended/rejected/disabled are statuses, not roles.
- Open registration; every new account starts `pending`; email confirmation remains enabled; protected access requires approval.
- Exactly one classroom; this is not multi-school or multi-tenant SaaS.
- Chat types: class-wide, subject-group, private.
- Archive lifecycle: archive → backup → verify backup and test restore → retain two months from successful verification/restore test → explicit Owner approval → permanent deletion. Never auto-delete on expiry.
- Private chats and private notes are not generally readable by Admins.
- Member 1/Account 1 owns final schema, migration ordering, shared contracts and integration decisions. Other members do not create or merge migrations.
- No production secrets in browser code, GitHub, source archives or AI prompts.

## Explicitly deferred; do not block unrelated v1 work

- Google Drive OAuth project/account details and consent-screen publishing: implement integration behind an unconfigured/disabled state until Owner configures it.
- Private-file streaming limits, upload-size/quarantine policy: do not claim production-ready file handling until decided and tested.
- SMTP, CAPTCHA and DNS: public-launch tasks; do not invent credentials/providers.
- Hosting provider/paid plan and production scheduler: deployment decision later; no paid services or production deployment without Owner approval.
- Notifications: in-app only in v1; email/push later.
- Event recurrence: none in v1.
- Account retention/privacy policy and minors/jurisdiction review: required before public launch.
- GitHub branch protection: verify plan support; otherwise enforce PR/review/check process operationally.
- Supabase Auth/RLS/Realtime/MFA configuration spike: required before production security sign-off.

## Approved but not expanded beyond the decision sheet

The approval applies to the listed recommendations exactly. It does not silently approve additional Member 2–5 proposal-register options that were not included in Decision Sheet 01. Where a member proposal adds an unapproved feature (e.g. blocking/reporting, read receipts, recurrence, per-user presence, per-student extensions), leave it out of v1 unless separately approved.
