# Member 2 (Identity & Classroom) — handoff report

Branch `feature/member-2-identity-classroom` (Git was available; baseline commit `74e11af` = Foundation as supplied, three commits on top: feature, handoff docs, manifest). Delivered as a full repository ZIP plus `member-2.patch`.

## 1. Features actually implemented (code exists AND is covered by an executed test unless marked)

**Identity**

- Registration (no role/status input, non-enumerating, rate limited), login (status-based landing, disabled → signed out, Remember me → session vs persistent cookie), logout, logout-all (audited), forgot/reset password, resend confirmation, e-mail-link callback route.
- Own profile read/update (pending: display name only; role/status keys rejected).
- Account list/detail (filters, keyset pagination), approve / reject / suspend / reactivate / disable with app-layer pre-checks mirroring the SQL (self, Owner protection, strict rank, legal transitions), audited denials, `account.status_changed` event.
- Role changes, delegated Admin permissions (bounded authority), ownership transfer (Owner + re-auth + typed phrase), member directory.
- Server Actions + controller layer; route-handler adapters for catalog I-4…I-12 (exported, not mounted).
- UI: login, register, check-email, forgot, reset, account status/onboarding, my account, admin accounts list + detail (status/role/permissions), ownership transfer. Mobile-first, labelled controls, loading/success/error/permission-denied states, English + Burmese.

**Classroom**

- Classroom settings read/update (+audit), academic years list/create/edit(planned)/activate, "my years", memberships list/add/end, subjects list/create/update (active year only, audited), subject enrollments (desired-set diff) + enroll-all, archive-aware visibility, `ClassroomPort` implementation, route-handler adapters for catalog C-1…C-3, C-5…C-8 (exported, not mounted).
- UI: classroom overview/settings, subjects, subject detail (edit + enrollments), academic years, year detail (edit/activate/members).

## 2. Not implemented / blocked

- **C-4 archive a year** — no `ops.archive_year` in migrations 001–008 (SCHEMA_PROPOSAL S-P1). The UI states it is not available.
- CAPTCHA widget (field supported, widget not rendered). Avatar URLs (always `null`; needs Files module). Admin e-mail display (intentionally absent, D-026).
- Mounting of API handlers, root page redirect, navigation wiring (Member 1).

## 3. File paths

See `CHANGED_FILES.md` (git-generated). Summary: `src/modules/identity/**`, `src/modules/classroom/**`, `src/app/{auth,accounts,classroom,academic-years,admin/identity}/**`, `docs/proposals/member-2/**`. **0 files modified, 0 deleted; no package file, migration, shared contract, platform file, layout or AppShell touched** (verified with `git diff --name-status`).

## 4. Existing shared contracts reused (not redefined)

`RegisterRequest`, `UpdateOwnProfile`, `SetAccountStatusRequest`, `ChangeRoleRequest`, `SetAdminPermissionRequest`, `Profile`, `ProfileSummary`, `Classroom`, `AcademicYear`, `YearMembership`, `Subject`, `SubjectEnrollment`, `PageQuery`, `PERMISSION_CATALOG`, ids, `Result/AppError`, `AuthContext`, `AuditService`, `EventBus`, `ClassroomPort`; platform: `withApi`, `parseJsonBody/parseQuery`, `requireApproved/Permission/Owner/RecentReauth`, `outranks`, `OpsClient`, `mapDbError`, `RATE_LIMIT_RULES`, audit/event/testing helpers.

## 5. New module-local types and why they are not shared

See CONTRACT_PROPOSAL.md (C-P1…C-P9): request schemas for flows the contracts do not define, admin `AccountRecord`, `AdminPermissionsView`, `SubjectView`, `MembershipView`, `ActionResult`. Promotion is Member 1's decision.

## 6. Proposals

CONTRACT_PROPOSAL.md · API_PROPOSAL.md (incl. the one non-catalog route, `/auth/callback`) · SCHEMA_PROPOSAL.md · FOUNDATION_CHANGE_REQUEST.md (F-1 Remember-me lost on refresh; F-2 event bus/rate limiter singletons; F-3 root page; F-4 i18n catalogs).

## 7. Database objects referenced

- **Existing (migrations 001–008):** `profiles`, `admin_permission_grants`, `member_directory()`, `get_profile_summaries()`, `classroom`, `academic_years`, `academic_year_memberships`, `subjects`, `subject_enrollments`; `ops.set_account_status`, `change_role`, `set_admin_permission`, `transfer_ownership`, `create_year`, `update_year`, `activate_year`, `add_membership`, `end_membership`, `enroll_all_members`, `record_app_audit`.
- **Proposed-only (not referenced by code):** `ops.archive_year`, transactional ops for subjects/classroom settings/enrollments, cross-user membership read functions.
- No migration was created, edited or run.

## 8. Tests and exact status

See TEST_RESULTS.md. In short: **159/159 module tests pass under a local vitest-compatible runner; 0 type errors in Member 2 code against stubbed React/Next/Supabase typings; `check:boundaries`, `check:migrations`, `check:secrets` pass.** Real vitest, ESLint, `next build`, Playwright, DB tests: **not run** (no network). Do not read this as "CI green".

## 9. UI routes needing Member 1 wiring

INTEGRATION_NOTES.md (route/who/page table, root redirect, nav, handler mounting).

## 10. Known gaps and what cannot yet be end-to-end tested

- **Nothing was tested against a live Supabase.** The two Supabase repositories, the auth gateway, RLS behaviour, the `ops.*` functions' real rules, e-mail confirmation/recovery links and cookies are verified only against recording fakes. The fake `ops` deliberately does not re-implement SQL.
- Pages (`ui/pages.tsx`) and routes were type-checked against stubs but never rendered under Next; only `ActionForm` was rendered (server-side) in tests. No browser, accessibility-tool, responsive or Playwright check was done.
- Burmese strings were written without native review.
- Remember-me is honoured only until the first token refresh (F-1).
- `ClassroomPort` answers about other users fail closed (C-P8); `account.status_changed` has no subscribers until a shared bus exists (F-2).
- Subject/classroom-setting writes are not atomic with their audit row (S-P2).
- ESLint was not run; two likely findings are listed in TEST_RESULTS.md.
- The `?next=` query on the e-mail redirect URL must be accepted by the Supabase redirect allow-list (unverified).
