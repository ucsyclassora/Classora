# PERMISSION_MATRIX.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/PERMISSION_MATRIX.md` · Git: `docs/architecture/PERMISSION_MATRIX.md`
> Version 0.1 · 2026-12-10

Legend: **[C]** confirmed requirement · **[R]** recommendation · **[D]** needs Owner decision. ✔ allowed · ✘ denied · ◐ conditional (see notes) · `—` not applicable.

**Important gap:** the supplied documents fix the *roles* and the *boundaries* (Owner supreme; Senior Admin cannot touch Owner/elevate self; Admin permissions configurable "within bounded authority") but never list the concrete admin capabilities. The catalog in §3 is therefore a **recommended** set for Owner approval (D-006, D-007).

---
## 1. Roles, statuses, invariants
Rank: `owner (4) > senior_admin (3) > admin (2) > member (1)`. Statuses are independent of role.

| ID | Invariant | Class |
|---|---|---|
| INV-01 | Exactly one Owner exists after bootstrap; at most one at all times. | [C] |
| INV-02 | Only the Owner appoints/removes Senior Admins. | [C] |
| INV-03 | Senior Admin cannot appoint/remove/replace the Owner, alter Owner permissions, elevate self, or acquire Owner authority. | [C] |
| INV-04 | The Owner's account must always be `approved`; it cannot be rejected/suspended/disabled/anonymized/deleted. | [R] |
| INV-05 | A user can never change their own role or account status, nor approve themselves. | [C] |
| INV-06 | Actor must **strictly outrank** the target for status/role actions (admin acts on members only; senior_admin on admins and members; Owner on all except self-protection above). | [R] |
| INV-07 | Admin-delegated permissions are granted only from the `delegable_to_admin` set and only if the grantor holds them (no amplification). | [R]/[D-007] |
| INV-08 | Pending, rejected, suspended, disabled accounts cannot use protected features (§2). | [C] |
| INV-09 | Private notes, private chats, private files, and other users' submissions have **no** blanket admin/Owner read path. | [C] |
| INV-10 | Archive access = historical membership **and** currently `approved` account; archived content is read-only for everyone. | [C]+[R] |
| INV-11 | Permanent archive deletion needs explicit Owner approval even after retention expiry; no schedule can perform it. | [C] |
| INV-12 | UI visibility is never authorization; every action is checked server-side and in the database. | [C] |

## 2. Account-status gating
| Capability | pending | approved | rejected | suspended | disabled |
|---|---|---|---|---|---|
| Sign in / sign out / session refresh | ✔ (after email confirmation) | ✔ | ◐ D-029 | ◐ D-029 (sign-out only) | ✘ |
| Own status page (`(onboarding)` routes) | ✔ | — | ✔ (shows notice) | ✔ (shows notice) | ✘ |
| Edit own display name/locale/theme | ✔ | ✔ | ✘ | ✘ | ✘ |
| Resend confirmation / reset password | ✔ | ✔ | ✔ | ✔ | ✘ |
| Any protected classroom feature (lessons, files, chat, notes, schedule, notifications, archive) | ✘ | ◐ per role/resource rules | ✘ | ✘ | ✘ |
| Appear in member directory / be added to year membership | ✘ | ✔ | ✘ | ✘ | ✘ |
| Receive notifications / reminders / chat delivery | ✘ | ✔ | ✘ | ✘ | ✘ |
| Realtime subscription | ✘ | ✔ | ✘ | ✘ | ✘ |
**Enforcement:** `private.is_approved()` as a RESTRICTIVE baseline policy on every protected table; `requireApproved()` in the service layer; suspended/disabled transitions also revoke sessions (global sign-out) so JWTs stop being refreshed. Allowed status transitions: `pending→approved|rejected`, `approved→suspended|disabled`, `suspended→approved|disabled`, `rejected→pending` (re-review) [D-029], `disabled→approved` (Owner/Senior Admin only, audited).

## 3. Permission catalog (reference data → `permission_catalog`)
`O` = owner_only · `S` = Senior-Admin default · `D` = delegable to Admin by Owner/Senior Admin. Owner implicitly holds all.

| Key | Module | O | S | D | Meaning |
|---|---|---|---|---|---|
| `accounts.view` | identity | | ✔ | ✔ | list/see account records (status, role; not secrets) |
| `accounts.approve` | identity | | ✔ | ✔ | pending → approved |
| `accounts.reject` | identity | | ✔ | ✔ | pending → rejected |
| `accounts.suspend` | identity | | ✔ | ✔ | approved → suspended (rank rule applies) |
| `accounts.reactivate` | identity | | ✔ | ✔ | suspended → approved |
| `accounts.disable` | identity | | ✔ | | → disabled |
| `roles.appoint_admin` | identity | | ✔ | | member → admin [D-006] |
| `roles.remove_admin` | identity | | ✔ | | admin → member |
| `roles.appoint_senior_admin` | identity | ✔ | | | member/admin → senior_admin |
| `roles.remove_senior_admin` | identity | ✔ | | | senior_admin → admin/member |
| `admins.manage_permissions` | identity | | ✔ | | grant/revoke Admin permissions (bounded) |
| `ownership.transfer` | identity | ✔ | | | transfer Owner role [D-008] |
| `audit.view` | platform | | ✔ | | read audit events |
| `classroom.manage` | classroom | | ✔ | | edit classroom name/description/defaults |
| `years.manage` | classroom | | ✔ | | create/edit/activate academic years |
| `years.archive` | classroom | ✔ | | | archive a year [D-023] |
| `memberships.manage` | classroom | | ✔ | ✔ | add/end year memberships |
| `subjects.manage` | classroom | | ✔ | ✔ | create/edit subjects |
| `enrollments.manage` | classroom | | ✔ | ✔ | subject enrollments |
| `lessons.manage` | learning | | ✔ | ✔ | create/edit/publish lessons (others' too) |
| `assignments.manage` | learning | | ✔ | ✔ | create/publish/close assignments |
| `submissions.view_all` | learning | | ✔ | ✔ | view all submissions for grading (not notes/private) |
| `grades.manage` | learning | | ✔ | ✔ | grade/revise grades [D-015: who grades] |
| `grades.release` | learning | | ✔ | ✔ | make grades visible to students |
| `files.view_admin_only` | files | | ✔ | ✔ | read `admin_only` files |
| `files.manage_library` | files | | ✔ | ✔ | manage class-visible library files/folders |
| `files.moderate` | files | | ✔ | ✔ | remove others' class-visible files (never reads private) |
| `drive.manage_connection` | files | ✔ | | | connect/disconnect Google Drive |
| `archive.view` | archive | | ✔ | | see archive/backup status |
| `archive.operate` | archive | | ✔ | | run backup/verify/restore-test, request deletion |
| `archive.approve_deletion` | archive | ✔ | | | approve and execute permanent deletion |
| `chat.moderate` | communication | | ✔ | ✔ | delete messages in **class/subject** chats only |
| `events.manage` | schedule | | ✔ | ✔ | create/edit/cancel class events |
| `notifications.broadcast` | notifications | | ✔ | ✔ | send class announcements |

Admin default = **no** permissions until granted. Member has no catalog permissions (member capabilities are resource rules, §5).

## 4. Role × action matrix
| Action / resource | Owner | Senior Admin | Admin | Member | Status req. | Server enforcement | RLS | Audit |
|---|---|---|---|---|---|---|---|---|
| Register | — | — | — | — (anyone) | none | `auth.register` + rate limit/CAPTCHA | profile insert via trigger only | `identity.registration.created` (system) |
| View own profile | ✔ | ✔ | ✔ | ✔ | any (own) | `getMe` | own row | no |
| Approve/reject pending | ✔ | ✔ | ◐ with grant | ✘ | approved actor | `ops.set_account_status` | no client write | ✔ |
| Suspend/reactivate/disable | ✔ | ✔ (not Owner; not other Senior Admins) | ◐ suspend/reactivate members only, with grant | ✘ | approved actor | same | no client write | ✔ |
| Appoint/remove Senior Admin | ✔ | ✘ | ✘ | ✘ | approved | `ops.change_role` | no client write | ✔ |
| Appoint/remove Admin | ✔ | ✔ | ✘ | ✘ | approved | `ops.change_role` | no client write | ✔ |
| Grant/revoke Admin permissions | ✔ (any delegable) | ◐ only keys they hold | ✘ | ✘ | approved | `ops.set_admin_permission` | no client write | ✔ |
| Change Owner / elevate self | ◐ transfer only | ✘ | ✘ | ✘ | approved | `ops.transfer_ownership` | blocked by trigger | ✔ |
| View audit log | ✔ | ✔ | ✘ | ✘ | approved | `audit.view` | SELECT policy | no (read of audit is itself logged at [D-034]) |
| Edit classroom settings | ✔ | ✔ | ✘ | ✘ | approved | service + `classroom.manage` | UPDATE policy | ✔ |
| Create/activate year | ✔ | ✔ | ✘ | ✘ | approved | `ops.activate_year` | no client write | ✔ |
| Archive year | ✔ | ✘ | ✘ | ✘ | approved | `ops.archive_year` | no client write | ✔ |
| Manage memberships/subjects/enrollments | ✔ | ✔ | ◐ grant | ✘ | approved | service + permission | write via user-scoped client w/ policy or ops | ✔ (memberships) |
| Read published lesson | ✔ | ✔ | ✔ | ✔ (eligible member) | approved | `learning.getLesson` | SELECT policy | no |
| Create/edit/publish lesson | ✔ | ✔ | ◐ grant | ✘ | approved, year active | service + `lessons.manage` | write policy + freeze trigger | ✔ publish |
| Create/publish/close assignment | ✔ | ✔ | ◐ grant | ✘ | approved, year active | `assignments.manage` | same | ✔ |
| Submit / resubmit own | ✔ | ✔ | ✔ | ✔ (own only) | approved, year active, assignment open | submission service | `student_id = auth.uid()` | no |
| View others' submissions | ◐ `submissions.view_all` | ◐ | ◐ grant | ✘ | approved | policy | SELECT policy | ✔ if bulk export |
| Grade / revise grade | ✔ | ✔ | ◐ grant | ✘ | approved, year active | `grades.manage` | write policy + trigger | ✔ |
| See own grade | — | — | — | ✔ when released | approved | policy | SELECT policy | no |
| Private note (own) | ✔ own | ✔ own | ✔ own | ✔ own | approved | owner check | owner-only SELECT/UPDATE | no |
| Another user's private note | ✘ | ✘ | ✘ | ✘ | — | no code path | no clause | — |
| Shared/class note | ✔ if shared/class | ✔ | ✔ | ✔ if shared/class | approved | policy | share/class clauses | no |
| Upload/own files | ✔ | ✔ | ✔ | ✔ | approved, year active (if year-bound) | files service | owner policy | ✔ sharing changes |
| Read file | ✔ if allowed | ✔ if allowed | ✔ if allowed | ✔ if allowed | approved | `can_read_file` + download route | `private.can_read_file` | ✔ admin_only reads? [D-034] |
| Read others' **private** file | ✘ | ✘ | ✘ | ✘ | — | none | none | — |
| Manage Drive connection | ✔ | ✘ | ✘ | ✘ | approved | `ops` | server-only table | ✔ |
| Class/subject chat read/send | ✔ | ✔ | ✔ | ✔ (eligible) | approved, year active to send | chat service | membership-derived policy | no |
| Private chat | ✔ participants only | ✔ participants only | ✔ participants only | ✔ participants only | approved | participants check | pair-derived policy | no |
| Delete others' message | ◐ class/subject only | ◐ with `chat.moderate` | ◐ grant | ✘ | approved | `chat.moderate` | policy | ✔ |
| Events create/edit | ✔ | ✔ | ◐ grant | ✘ | approved, year active | `events.manage` | write policy | ✔ cancel |
| Read events | ✔ | ✔ | ✔ | ✔ (visibility rules) | approved | service | SELECT policy | no |
| Notifications read/mark own | ✔ | ✔ | ✔ | ✔ | approved | own only | recipient policy | no |
| Broadcast announcement | ✔ | ✔ | ◐ grant | ✘ | approved | `notifications.broadcast` | server insert | ✔ |
| Run backup/verify/restore test | ✔ | ✔ | ✘ | ✘ | approved | `archive.operate` | server-only | ✔ |
| Approve/execute permanent deletion | ✔ (fresh re-auth) | ✘ | ✘ | ✘ | approved | `ops.approve_deletion/execute_deletion` | server-only | ✔ |
| Read own archived content | ✔ | ✔ | ✔ | ✔ (historical member) | approved | archive-aware policy | `was_year_member` | ✔ on export |
| Write to archived year | ✘ | ✘ | ✘ | ✘ | — | read-only rule | RLS + trigger (blocks service role too) | — |

## 5. Resource ownership / participant rules
| Resource | Who may read | Who may write |
|---|---|---|
| Profile (own) | owner of profile; others see directory fields only [D-026] | owner: safe columns only |
| Lesson | draft: author + `lessons.manage`; published: eligible members | author or `lessons.manage` |
| Assignment | published: eligible members; draft: manage | `assignments.manage` |
| Submission/versions | student; graders with `submissions.view_all`/`grades.manage` | student (new versions only; immutable) |
| Grade | graders; student after release | `grades.manage` |
| Note | owner; share targets; class (if `class`) | owner |
| File | owner; explicit grants; visibility class/shared rules; references (lesson/submission/attachment) per `can_read_file`; `admin_only` with permission | owner; `write` grantees; `files.moderate` (delete class-visible only) |
| Conversation (class/subject) | eligible year members/enrollees | eligible members (year active) |
| Conversation (private) | exactly the two participants | the two participants |
| Message | conversation readers | sender (edit/delete rules D-017); moderators in class/subject |
| Event | by `visibility` | `events.manage` |
| Notification/reminder | recipient only | server/jobs; recipient marks read |
| Archive runs/backups/retention/deletions | `archive.view` | `ops` only |

## 6. Threat-driven checks that must exist as tests
1. Pending/rejected/suspended/disabled user calls every endpoint ⇒ denied (table-driven).
2. Direct PostgREST update of `profiles.role`/`account_status` by an authenticated user ⇒ denied (privilege + trigger).
3. Senior Admin tries: self-elevate, demote Owner, create second Owner, grant a key they lack, grant an `owner_only` key ⇒ denied + `denied` audit row.
4. Admin with no grant calls each admin action ⇒ denied; with grant ⇒ allowed only for permitted target ranks.
5. Concurrent promotion of two users to Owner ⇒ exactly one succeeds (unique index) and exactly-one invariant holds at commit.
6. Owner, Senior Admin, Admin each attempt to read another member's private note/chat/file ⇒ denied.
7. Write to any year-scoped table in an archived year using user client **and** service client ⇒ rejected.
8. Retention start attempted with failed verification or failed restore test ⇒ rejected; deletion without Owner approval or before expiry ⇒ rejected.
