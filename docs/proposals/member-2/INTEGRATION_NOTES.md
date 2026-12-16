# Member 2 — integration notes for Member 1

## Wiring required

1. **Mount API handlers** under `src/app/api/v1/**` (see API_PROPOSAL.md) — one-line re-exports.
2. **Navigation / authenticated layout** (Member 2 pages render content only, no shell). Suggested items (labels exist in the module catalogs: `cr.overview.title`, `cr.years.title`, `cr.subjects.title`, `admin.accounts.title`, `me.title`):

| Route                                                                                                 | Who                        | Page                                                              |
| ----------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------- |
| `/auth/login`, `/auth/register`, `/auth/check-email`, `/auth/forgot-password`, `/auth/reset-password` | public                     | auth pages (own centered card, no shell)                          |
| `/auth/callback`                                                                                      | public                     | email-link route handler (not in catalog — see API_PROPOSAL §2)   |
| `/accounts/status`                                                                                    | pending/rejected/suspended | onboarding status (approved users are redirected to `/classroom`) |
| `/accounts/me`                                                                                        | any signed-in              | profile, permissions, sign-out                                    |
| `/admin/identity/accounts`, `/admin/identity/accounts/{userId}`                                       | `accounts.view`            | review/approve, role, delegated permissions                       |
| `/admin/identity/ownership`                                                                           | Owner                      | ownership transfer                                                |
| `/classroom`, `/classroom/subjects`, `/classroom/subjects/{subjectId}`                                | approved                   | overview/settings, subjects, enrollments                          |
| `/academic-years`, `/academic-years/{yearId}`                                                         | approved                   | years, my years, memberships                                      |

Working names in `MEMBER_2_UI_IMPLEMENTATION_PLAN.md` were remapped onto the route folders Member 2 owns. Hiding nav items is UX only; every page and service re-checks. 3. **Root page** `src/app/page.tsx` redirect (F-3). 4. **Event bus / rate limiter singletons** (F-2) and **session-only cookies** (F-1). 5. **Supabase auth settings** already in `supabase/config.toml`: confirmations on, `/auth/callback` allowed. Verify the redirect allow-list accepts the `?next=` query. 6. Admin Owner bootstrapping and email templates are untouched.

## Other modules

- `ClassroomPort`: `getClassroomPort()` from `@/modules/classroom` (limitations: CONTRACT_PROPOSAL C-P8).
- Events published: `account.status_changed` (after a successful `ops.set_account_status`).
- Identity directory for pickers: `getIdentityRuntime().service.listDirectory(ctx, {})` (the classroom roster page already uses it via the identity index).

## Conventions

- Modules import each other only through the index (the classroom pages import `@/modules/identity`).
- Client components must not import a module index (it reaches `server-only`); the module's client file `ui/ActionForm.tsx` imports only shared code, and Server Actions are passed to it as props from server components.
- `ActionForm` exists twice (identity/classroom) to respect module boundaries; candidate for `shared/ui` promotion.
- No icon library exists in the Foundation, so none is used; status is text.
