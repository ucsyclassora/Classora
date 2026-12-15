# Owner handoff — Foundation v0.1.1 (historical; superseded by `docs/integration/A_HANDOFF.md`)

> **Superseded.** The Owner has approved the merge of all member code into one project, so the decision requested below ("do not approve parallel integration yet") is obsolete. The foundation-level verification gaps it lists are **still UNVERIFIED** (no network/Docker/Supabase CLI in the sandboxes used so far) and are carried into the gate table in `docs/integration/A_HANDOFF.md`.

## Original decision requested (historical)

Foundation v0.1.1 had not passed the mandatory gates because the build environment had no network, Docker or database. Nothing was simulated. Details: `VERIFICATION_REPORT.md`.

## What is solid (executed)

- Strict TypeScript compiles across all of `src/**`, tests and scripts — **against stubs** (not the real library types).
- 140 unit tests pass — via a **Vitest-API shim**, not real Vitest.
- Static gates pass: module boundaries, migration rules, SQL structure/arity, workflow YAML, secret scan.
- A real CI-breaking defect was found and fixed (invalid workflow YAML) and is now guarded.

## What is NOT verified (blocked)

`package-lock.json` · Prettier · ESLint · real `tsc` · real Vitest/coverage · `next build` · bundle check · **applying the 9 migrations** · **the 7 pgTAP files (Owner bootstrap, role changes, RLS, operator-only functions)** · Spike S-1 · GitHub branch protection.

## Exact instructions (on a networked machine with Docker + Supabase CLI; local stack only)

```bash
unzip classora-foundation-v0.1.1-stabilized.zip && cd classora
cp .env.example .env.local     # fill ONLY local values printed by `supabase status`; never hosted keys
npm install                    # creates package-lock.json
npm run verify:all             # every gate; writes docs/reports/verification-run.md; refuses non-local Supabase URLs
git add -A && git commit -m "chore: lockfile, formatting, first verified run"
```

Then: complete Spike S-1 (`docs/architecture/OWNER_APPROVAL_CHECKLIST.md` §A), enable branch protection, and send me `docs/reports/verification-run.md` plus any failing output. I will fix defects without weakening checks.
Owner-bootstrap rehearsal: `docs/runbooks/owner-bootstrap.md` (local only).

## Release conditions

Tag a release only when the gates G1–G10 (`docs/integration/A_HANDOFF.md`) are green on real tooling. The former rule "no module merges until the tag" is retired (`docs/architecture/MODULE_INTAKE_POLICY.md`).

## Accounts 2–5 (built on v0.1.0)

Compatible by measurement: `src/shared/contracts` and exported platform APIs are unchanged since v0.1.0. Their code is now merged into this tree (see `INTEGRATION_STATUS.md`); note the stricter JSON content-type and the enrollment-integrity trigger.

## Still planned at the time of writing

Migrations 0010–0018 (files, learning, notes, communication, schedule, archive, final RLS audit, scheduler). Tracked now in `docs/integration/A_PROGRESS.md`.
