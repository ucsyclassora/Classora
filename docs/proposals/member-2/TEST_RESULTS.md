# Member 2 — test results (exact, as executed)

Environment: **no network** (`npm install` impossible), Node + TypeScript 6.0.3 + zod from a pre-installed tool directory. **Real vitest, ESLint, Next.js, Playwright and Supabase were NOT available and were NOT run.**

```
### 1. Module unit/component tests (local vitest-compatible runner, node:test based)
$ REPO_ROOT=$PWD node --import harness/register.mjs --test <all src/modules/**/*.test.ts(x)>
# tests 159
# suites 36
# pass 159
# fail 0
# cancelled 0
# skipped 0

### 2. Foundation tests under the same runner (sanity check of the runner itself)
not ok 1 - audit service
not ok 6 - env validation
# tests 104
# pass 102
# fail 2

### 3. TypeScript (tsc 6.x from /opt/npm-tools) with the repo tsconfig flags + hand-written stubs for uninstalled packages
$ tsc -p harness/tsconfig.check.json --noUnusedLocals   (errors under src/modules and src/app)
errors in src/modules + src/app: 0
errors elsewhere (Foundation files vs. permissive stubs, not Member 2 code): 10

### 4. Repository check scripts (real, plain node, unmodified)
$ node scripts/check-boundaries.mjs
Module boundaries OK (163 files scanned).
$ node scripts/check-migrations.mjs
Migrations OK (8 files). NOTE: static checks only — run `npm run db:reset && npm run db:test` for the real verification.
$ node scripts/check-secrets.mjs
Secret scan OK (245 files).
```

## How to read this honestly

- Section 1 ran the repo's own `*.test.ts(x)` files through a small local runner that implements the vitest API subset used (`describe/it/expect` + 12 matchers) on top of `node:test`, with a custom ESM loader (TS transpile, `@/` alias, stubs for `server-only` and the Supabase packages). The runner is delivered in `verification-harness/` next to the repo, **outside** it. It is not vitest; run the real thing with `npm run test` (expected to pass, but not yet observed).
- Section 2: 2 Foundation test files fail under this runner only because it lacks the matcher `toBeInstanceOf` (and similar); they are untouched Foundation tests, unrelated to Member 2 code. This is why the runner's limits are stated instead of hidden.
- Section 3 type-checks with the repo's strict flags (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, …) against the **real** zod and the **real** shared contracts, but with hand-written permissive stubs for `react`, `next/*` and `@supabase/*`. It proves our logic types; it does **not** prove correct use of the real React/Next/Supabase type definitions. The 10 other errors are Foundation files (middleware, shared/ui, platform/supabase) complaining about those stubs.
- Section 4 are the repo's real scripts, unmodified. `check-migrations` is static only (its own note).

## Not run (exact commands for Member 1 / CI)

```
npm install
npm run lint            # eslint . (type-aware rules: unsafe-* on Supabase `any`, require-await, hooks)
npm run typecheck       # tsc --noEmit with real @types/react, next, @supabase/*
npm run test            # vitest run
npm run check:bundle    # client-bundle check (needs `next build`)
npm run db:reset && npm run db:test     # real migrations + DB tests
npm run test:e2e        # Playwright
```

Likeliest first failures to look at: ESLint `no-unsafe-assignment` on `const { data, error } = await supabase…` in the two Supabase repositories (Foundation's own `audit-events` route uses the same pattern), and real-React typing of `startTransition(async …)` in `ActionForm`.
