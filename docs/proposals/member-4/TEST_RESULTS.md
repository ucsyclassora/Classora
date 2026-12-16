# Test results (Member 4) — exact commands and output

Environment: Node v22.23.5, npm 10.9.9, dependencies installed with `npm install --no-package-lock` (the package has no lockfile; none was created or kept).
All tests use fakes: **no live Google Drive, Supabase, email or network call was made.** Component tests render with a test double for `@/shared/ui`
(see `FOUNDATION_CHANGE_REQUEST.md` §1).

## Baseline (unmodified Foundation, before any change of mine)

| Check                                     | Result                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                        | 2 errors: `src/platform/supabase/server-client.ts(16,16)` and `update-session.ts(15,16)` — TS7006 implicit `any` |
| `npx vitest run`                          | 125 tests passing                                                                                                |
| `npx eslint .`                            | 18 errors in 10 files (listed below) — none in my paths                                                          |
| `npx prettier --check .`                  | 76 Foundation files already not formatted                                                                        |
| boundaries / secrets / migrations scripts | OK                                                                                                               |

Baseline lint files: `next.config.ts`, `src/platform/authz/authz.test.ts`, `authz/server.ts`, `idempotency/server.ts`, `jobs/server.ts`, `supabase/authz-db.ts`, `supabase/ops.ts`, `supabase/server-client.ts`, `supabase/update-session.ts`, `src/shared/ui/AppShell.tsx`.

## After (final run)

```
$ npx tsc --noEmit
src/platform/supabase/server-client.ts(16,16): error TS7006: Parameter 'cookiesToSet' implicitly has an 'any' type.
src/platform/supabase/update-session.ts(15,16): error TS7006: Parameter 'cookiesToSet' implicitly has an 'any' type.
(exit: tsc reports the 2 pre-existing errors above and nothing else)

$ npx eslint src/modules src/app/files src/app/drive src/app/archive
(exit 0; empty output = 0 problems)

$ npx eslint .   # whole repo
errors: 18 in 10 files
in Member 4 paths: 0

$ npx prettier --check src/modules src/app/files src/app/drive src/app/archive docs/proposals/member-4
Checking formatting...
All matched files use Prettier code style!

$ npx vitest run
 ✓ src/modules/files/ui/FilesPage.test.tsx (11 tests) 1007ms
 ✓ src/modules/archive/ui/ArchivePage.test.tsx (7 tests) 336ms
 ✓ src/modules/drive/ui/DrivePanel.test.tsx (5 tests) 226ms
 ✓ src/modules/files/service/files-service.test.ts (33 tests) 66ms
 ✓ src/modules/files/http/routes.test.ts (12 tests) 66ms
 ✓ src/modules/archive/service.test.ts (30 tests) 47ms
 ✓ src/modules/drive/connection.test.ts (13 tests) 32ms
 ✓ src/modules/files/domain/access.test.ts (11 tests) 30ms
 ✓ src/modules/archive/http/routes.test.ts (4 tests) 31ms
 ✓ src/modules/files/testing/hygiene.test.ts (9 tests) 29ms
 ✓ tests/unit/boundaries.test.ts (10 tests) 26ms
 ✓ src/modules/files/service/folder-service.test.ts (7 tests) 21ms
 ✓ tests/unit/sql-lint.test.ts (8 tests) 17ms
 ✓ src/platform/http/http.test.ts (15 tests) 16ms
 ✓ src/shared/i18n/i18n.test.ts (6 tests) 15ms
 ✓ src/modules/drive/google-gateway.test.ts (9 tests) 15ms
 ✓ src/modules/archive/domain/domain.test.ts (15 tests) 15ms
 ✓ src/modules/drive/crypto.test.ts (8 tests) 12ms
 ✓ src/shared/contracts/contracts.test.ts (17 tests) 12ms
 ✓ src/platform/authz/authz.test.ts (18 tests) 9ms
 ✓ src/modules/files/ui/uploader.test.ts (9 tests) 8ms
 ✓ src/shared/contracts/permission-catalog.parity.test.ts (5 tests) 8ms
 ✓ src/platform/config/env.test.ts (7 tests) 7ms
 ✓ src/modules/files/domain/policy.test.ts (13 tests) 7ms
 ✓ src/platform/jobs/jobs.test.ts (4 tests) 5ms
 ✓ src/platform/audit/audit.test.ts (4 tests) 6ms
 ✓ src/platform/supabase/ops-client.test.ts (7 tests) 6ms
 ✓ src/platform/logging/logging.test.ts (5 tests) 6ms
 ✓ src/platform/idempotency/idempotency.test.ts (7 tests) 6ms
 ✓ tests/unit/secrets.test.ts (3 tests) 5ms
 ✓ src/platform/events/events.test.ts (2 tests) 4ms
 ✓ src/shared/ui/globals.css.test.ts (4 tests) 4ms
 ✓ src/platform/rate-limit/rate-limit.test.ts (3 tests) 3ms
 Test Files  33 passed (33)
      Tests  321 passed (321)
   Duration  16.16s (transform 1.73s, setup 0ms, collect 4.76s, tests 2.10s, environment 1.75s, prepare 2.80s)

$ node scripts/check-boundaries.mjs
Module boundaries OK (169 files scanned).
$ node scripts/check-secrets.mjs
Secret scan OK (256 files).
$ node scripts/check-migrations.mjs
Migrations OK (8 files). NOTE: static checks only — run `npm run db:reset && npm run db:test` for the real verification.
```

Delta: **+196 tests, all passing** (125 → 321), 0 new type errors, 0 new lint errors, my paths Prettier-clean.

## Not run / could not be run

- `npx next build` — webpack **compiled successfully** (including `/files`, `/drive`, `/archive`), then stopped on the 2 pre-existing type errors above. It also rewrote `tsconfig.json` (reverted).
- `npm run db:reset && npm run db:test` — no database here and I add no migrations; the migration script ran in its static mode only.
- Playwright e2e — nothing end-to-end can run: no routes are wired, no approved schema, no Google credentials.
- `npm run test:coverage` thresholds apply to `src/platform/**` and `src/shared/contracts/**` only and were not affected.

## Mutation sanity checks performed

To confirm tests can fail, I temporarily broke (then restored) three guards: class-visibility check in `access.ts` (5 tests failed), retention-elapsed check in `retention.ts`
(4 failed), the Owner-role check in `archive/service.ts` (1 failed). A UTF-8 sniffing bug (invalid bytes treated as text) and a flaky tamper test were found and fixed by the tests/runs.
