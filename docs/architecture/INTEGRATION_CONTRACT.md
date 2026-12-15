# Integration contract for Accounts 2–5

Everything here is binding. If something you need is missing, **ask Account 1**; do not work around it.

## 1. Layout and ownership

```
src/app/**            routes/pages (thin: call module services)         – each account for its own routes
src/modules/<name>/   your module. Public surface = <name>/index.ts      – owning account
src/platform/<area>/  shared server/runtime infrastructure               – Account 1
src/shared/{contracts,ui,i18n,db}/                                       – Account 1
supabase/**           migrations, config, pgTAP tests                    – Account 1 ONLY
scripts/**, .github/**, root config                                      – Account 1
```

Module names: `identity`, `classroom`, `learning`, `files`, `archive`, `communication`, `schedule`, `notifications`. Inside a module use relative imports; layout is yours (`service.ts`, `repository.ts`, `schemas.ts`, `components/`, `index.ts`).

## 2. Import rules (enforced by `npm run check:boundaries` + ESLint)

| From                    | May import                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `app/`                  | `@/modules/<name>` (index only), `@/platform/*`, `@/shared/*`                                               |
| `modules/X`             | own files (relative), `@/platform/*`, `@/shared/*`, `@/modules/Y` (**index only**)                          |
| `platform/`             | `platform`, `shared` only                                                                                   |
| `shared/`               | `shared` only                                                                                               |
| any `'use client'` file | nothing that is server-only: no `server.ts`/`server/` entries, no `import 'server-only'`, no `next/headers` |
| service-role client     | nowhere outside `src/platform/**` (modules call `getOps()`)                                                 |

## 3. Public exports

| Import path                          | Contents                                                                                                                                                                                                                                                                                                                                                                        | Client-safe |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `@/shared/contracts`                 | branded IDs, enums, `PERMISSION_KEYS/CATALOG`, `AuthContext`, `Result/AppError/ok/err/appError`, `ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE`, `PageQuery`, all Zod schemas (identity, classroom, learning, files, communication, schedule, audit), `DomainEvent/EventBus`, ports (`AuthorizationService`, `ClassroomPort`, `FilesPort`, `FileReferenceResolver`, `AuditService`) | ✅          |
| `@/shared/i18n`                      | `createTranslator`, `formatInstant`, locale helpers                                                                                                                                                                                                                                                                                                                             | ✅          |
| `@/shared/ui`                        | `AppShell`, `BrandLogo`, `LocaleProvider/useLocale`, `ThemeProvider/useTheme`, `LoadingState/EmptyState/ErrorState/PermissionDenied/SuccessToast`                                                                                                                                                                                                                               | ✅          |
| `@/platform/http`                    | `withApi`, `parseJsonBody`, `parseQuery`, `jsonOk/jsonError`, `resolveRequestId`                                                                                                                                                                                                                                                                                                | ✅          |
| `@/platform/authz`                   | `requireApproved`, `requirePermission`, `requireAnyPermission`, `requireOwner`, `outranks`, `notFound`, `requireRecentReauth`, `lastAuthenticatedAt`, `createAuthorizationService`                                                                                                                                                                                              | ✅          |
| `@/platform/authz/server`            | `getAuthorizationService()` (request-scoped)                                                                                                                                                                                                                                                                                                                                    | ❌ server   |
| `@/platform/audit` / `/server`       | `createAuditService` / `getAuditService()`                                                                                                                                                                                                                                                                                                                                      | ✅ / ❌     |
| `@/platform/events`                  | `createInMemoryEventBus`                                                                                                                                                                                                                                                                                                                                                        | ✅          |
| `@/platform/jobs` / `/server`        | registry + `processDueJobs` / `createSupabaseJobStore`                                                                                                                                                                                                                                                                                                                          | ✅ / ❌     |
| `@/platform/idempotency` / `/server` | `runIdempotent`, `parseIdempotencyKey` / `createSupabaseIdempotencyStore`                                                                                                                                                                                                                                                                                                       | ✅ / ❌     |
| `@/platform/rate-limit`              | `RATE_LIMIT_RULES`, `createInMemoryRateLimiter`                                                                                                                                                                                                                                                                                                                                 | ✅          |
| `@/platform/logging`                 | `getLogger`, `createLogger`, redaction                                                                                                                                                                                                                                                                                                                                          | ✅          |
| `@/platform/config` / `/server`      | `getPublicEnv` / `getServerEnv`, `getDriveConfigStatus`                                                                                                                                                                                                                                                                                                                         | ✅ / ❌     |
| `@/platform/supabase`                | `createBrowserSupabaseClient`                                                                                                                                                                                                                                                                                                                                                   | ✅          |
| `@/platform/supabase/server`         | `createServerSupabaseClient()` (user-scoped, RLS), `getOps()`                                                                                                                                                                                                                                                                                                                   | ❌ server   |
| `@/platform/testing`                 | `makeAuthContext`, `newTestUserId`, `createRecordingAuditService`, `createRecordingEventBus` — **tests only**                                                                                                                                                                                                                                                                   | —           |

## 4. Route handler pattern

```ts
export const POST = withApi(async ({ request }) => {
  const authz = await getAuthorizationService();
  const ctx = await authz.getContext(request); // 401 / ACCOUNT_* handled here
  if (!ctx.ok) return ctx;
  const allowed = authz.requirePermission(ctx.value, 'lessons.manage');
  if (!allowed.ok) return allowed;
  const body = await parseJsonBody(request, CreateLessonRequest); // .strict() schemas
  if (!body.ok) return body;
  // … resource authorization (membership/enrollment/ownership), authz.assertYearWritable(year) for writes …
  // … service call, audit via getAuditService().record(ctx.value, {...}) …
  return ok({ data: result, status: 201 });
});
```

Rules: validate with `.strict()` schemas; never read role/status from JWT/metadata/request; hide existence with `notFound()` for resources the caller cannot know; never put secrets/bodies/Drive IDs in logs or audit metadata; use `Idempotency-Key` (`runIdempotent`) for creates that must not duplicate.

## 5. Database access

- **Default:** the user-scoped client from `createServerSupabaseClient()` — RLS applies.
- **Privileged writes:** only through `getOps()` (typed wrappers over `ops.*`). Never create a service-role client.
- Never query another module's tables; call its port/service.
- Realtime payloads carry signals only (never message bodies).

## 6. `getOps()` catalog (all enforce permission + rank + audit inside the transaction)

| Method                                         | Needs                                                                             | Notes                                                                                    |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `setAccountStatus(ctx, user, to, reason?)`     | `accounts.approve/reject/suspend/reactivate/disable` per transition               | owner protected; no self-action; strict rank; revokes sessions on suspend/disable/reject |
| `changeRole(ctx, user, to)`                    | `roles.appoint_admin/remove_admin` (Owner/Senior), `roles.*_senior_admin` (Owner) | never to/from `owner`; revokes Admin grants on demotion                                  |
| `setAdminPermission(ctx, admin, key, granted)` | `admins.manage_permissions` + holding the key to grant                            | key must be delegable; grantee must be an Admin                                          |
| `transferOwnership(ctx, newOwner, reauthAt)`   | Owner + re-auth ≤ 10 min                                                          | target = approved Senior Admin                                                           |
| `createYear/updateYear/activateYear`           | `years.manage`                                                                    | only planned years editable; one active year                                             |
| `addMembership/endMembership`                  | `memberships.manage`                                                              | target must be approved; ending ends enrollments                                         |
| `enrollAllMembers(ctx, subject)`               | `enrollments.manage`                                                              | D-021 bulk action                                                                        |
| `recordAppAudit(...)`                          | service                                                                           | use `AuditService` instead                                                               |

Return `Result<T, AppError>`; codes include `FORBIDDEN`, `OWNER_PROTECTED`, `CONFLICT`, `NOT_FOUND`, `ARCHIVE_READ_ONLY`, `PRECONDITION_FAILED`, `REAUTH_REQUIRED`.

## 7. What exists in the database now / how to request more

Available (migrations 0001–0009): `profiles`, `audit_events`, `permission_catalog`, `admin_permission_grants`, `system_state`, `idempotency_keys`, `background_jobs`, `classroom`, `academic_years`, `academic_year_memberships`, `academic_year_member_snapshots`, `subjects`, `subject_enrollments`; RPCs `get_my_auth_context`, `member_directory`, `get_profile_summaries`, `get_classroom_public`; helpers used by policies (`private.is_year_member`, `was_year_member`, `is_enrolled`, `can_view_year_content`, `has_permission`).
Not yet available: files, learning, notes, communication, schedule, notifications, archive tables (0010–0014). **File an issue `DB request: <table>`** with: columns, who reads/writes, year-scoping, privacy rule, indexes you expect. Account 1 writes migration + pgTAP and replies with the type contract. Until then, code against `src/shared/contracts` types and test doubles.
Year-scoped tables must have `academic_year_id` and get the archive-freeze trigger.

## 8. Environment variable names

See `ENVIRONMENT_VARIABLES.example`. Modules read config only through `@/platform/config`; adding a variable is an Account 1 change.

## 9. Commands

`npm run dev | build | lint | typecheck | test | test:coverage | test:e2e | check | check:boundaries | check:migrations | check:secrets | check:bundle | db:start | db:reset | db:test | db:types`. Run `npm run check` before every PR.

## 10. Migration policy

Only Account 1 creates or edits files in `supabase/`. A module PR that touches `supabase/**` is rejected. Never edit an applied migration.

## 11. Branches and PRs

`feature/<account>-<module>-<topic>`; one PR per module; CI (`CI`, `Database tests`, `Security`) must pass; CODEOWNERS review; no direct pushes to `main`; no production actions. Use the PR template checklist.

## 12. UI and i18n

Use the shared shell and the five states. Every user-visible string goes through `createTranslator`/`useLocale().t` with keys added to **both** `en.json` and `my.json` (a test enforces key parity). Ordinary content is not selectable by design; mark selectable regions (chat text, copyable codes) with `data-selectable`. Dates are UTC on the wire; display with `formatInstant` (Asia/Yangon).

## 13. Testing

Use `@/platform/testing`. Required per endpoint: allowed, denied, **each non-approved status**, wrong-role/permission, strict-schema rejection, archived-year write where relevant, and no secret/body in logs/audit.

## 14. Known gaps (do not rely on)

No CSP yet; in-memory rate limiter only; scheduler undecided; `ops.archive_year` and all post-0009 tables are not available; Burmese copy unreviewed; `database.types.ts` is generated locally (`npm run db:types`), not committed.
