# Owner approval checklist — foundation v0.1.1

Legend: 🔴 **Mandatory blocker** — Accounts 2–5 must not start until done. 🟡 **Decision with a safe default** — does not block; decide before the stage noted. ⚪ Optional improvement.

## 🔴 A. Mandatory blockers (all require a networked machine with Docker + Supabase CLI)

These could **not** be executed in the sandbox that produced v0.1.0 and v0.1.1 (no network/Docker/Postgres), so none is "done" yet.
One command runs them all and writes `docs/reports/verification-run.md`: `npm run verify:all`.

**Gate status at the latest review:** A6 ✅ passed (static gates executed). A1–A5, A7–A10 ⛔ blocked by the environment (not failed, not run). A11 ⏸ Owner-only. A12 ⏸ not eligible. See `docs/reports/VERIFICATION_REPORT.md` §1. A1–A11 are the gates; A12 is the approval that follows them.

| #   | Gate                                                       | Command                                                                                                                          | Passing means                                                   |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A1  | Install deps + **generate and commit `package-lock.json`** | `npm install` then `git add package-lock.json`                                                                                   | lockfile exists; CI's `Require lockfile` step passes            |
| A2  | Format once                                                | `npm run format && npm run format:check`                                                                                         | no diff; commit the reformat                                    |
| A3  | Lint                                                       | `npm run lint`                                                                                                                   | 0 errors (fix rule-tuning issues; do not blanket-disable rules) |
| A4  | Typecheck against real `next`/`react`/`@supabase/*` types  | `npm run typecheck`                                                                                                              | 0 errors                                                        |
| A5  | Unit tests on **real Vitest**                              | `npm run test` and `npm run test:coverage`                                                                                       | all pass; thresholds met (or adjusted with a recorded baseline) |
| A6  | Static gates                                               | `npm run check:boundaries && npm run check:migrations && npm run check:sql && npm run check:workflows && npm run check:secrets`  | exit 0 (**already passing**)                                    |
| A7  | Apply all 9 migrations on a **local** Supabase             | `npm run db:start && npm run db:reset`                                                                                           | no SQL error                                                    |
| A8  | pgTAP suite                                                | `npm run db:test`                                                                                                                | 7 files, 0 failures                                             |
| A9  | Production build + bundle check                            | `npm run build && npm run check:bundle`                                                                                          | build ok; no service-role name/value in `.next/static`          |
| A10 | **Spike S-1** (below)                                      | manual, ~30 min                                                                                                                  | every item behaves as stated                                    |
| A11 | GitHub protection                                          | branch protection on `main` (PRs only; required checks `CI`, `Database tests`, `Security`); real handles in `.github/CODEOWNERS` | PR from a branch cannot merge red                               |
| A12 | Owner approval                                             | tag `foundation-v0.1.1` after A1–A11                                                                                             | Accounts 2–5 released                                           |

**Spike S-1** (run against the local stack only):

1. Trigger on `auth.users` created; a signup produces a `pending` member profile + `identity.registration.created` audit row.
2. `supabase.schema('ops').rpc('set_account_status', …)` works with the **service** key and fails (permission denied) with the **anon** and a **user** key.
3. A signed-in user calling `PATCH /rest/v1/profiles?id=eq.<me>` with `{"role":"owner"}` is rejected.
4. After `ops.set_account_status(... 'suspended')`, the target's `auth.sessions` rows are gone (else the response says `sessionsRevoked:false`; DB gating still denies — record which).
5. `select ops.bootstrap_owner(...)` works in psql as the migration role, and is denied for `service_role`.
6. Local `config.toml` loads on your CLI version (`major_version = 17`, `[auth.rate_limit]` keys); adjust keys the CLI rejects.

## 🟡 B. Decisions (defaults implemented; decide by the stage shown)

| #     | Decision                                        | Default                                            | Needed by                                       |
| ----- | ----------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| D-004 | Scheduler (Vercel Cron vs pg_cron)              | none wired; `POST /api/v1/internal/jobs/run` ready | Stage 5                                         |
| D-012 | Production rate-limit store                     | in-memory (single process)                         | Stage 5                                         |
| D-026 | Member-directory fields                         | id, display name, avatar                           | before Account 2 directory UI (default is safe) |
| D-029 | `rejected → pending`; who re-enables `disabled` | not implemented; `accounts.disable` holders        | before Account 2 account UI polish              |
| D-034 | Audit hash chain                                | not implemented                                    | Stage 4                                         |
| D-036 | Grant matrix review                             | deny-by-default; pgTAP-asserted                    | Stage 4                                         |
| —     | Ownership-transfer re-auth window               | 10 min                                             | Stage 3                                         |
| —     | Password minimum                                | 10 chars                                           | Stage 5                                         |

## ⚪ C. Optional improvements (not blockers)

- Ban disabled accounts at the Auth layer (`banned_until`) — see DECISIONS C-023.
- Nonce-based Content-Security-Policy (needs real pages).
- Native-speaker review of the ~30 Burmese strings.
- Playwright browsers + `npm run test:e2e` once routes exist beyond health.
- "Remember me"/session-lifetime policy (Supabase defaults apply).
- Hosted-project settings (Stage 5, **Owner only**): expose only `public` + `ops` API schemas (never `private`), SMTP, CAPTCHA, Google OAuth, domain.

## D. Owner-only operations (never done by code or agents)

Create hosted Supabase projects and secrets yourself; never paste keys into chat/Git/issues; rehearse `docs/runbooks/owner-bootstrap.md` locally first; no production deployment before explicit approval.
