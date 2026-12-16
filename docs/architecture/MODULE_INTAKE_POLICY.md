# Module intake policy — superseded by the Owner-approved merge

**Status:** the Project Owner (sole integrator) has approved merging the Foundation and the Member 2–5 code bases into **one
project** (integration spec §0). The earlier policy ("no module code is merged; parallel integration is not approved; modules
stay on their own branch until an intake gate is met") is **retired**. Member boundaries (Member 1…5, Account 1…5) are history,
not rules; the code is maintained as a single code base.

What stays binding (security and engineering rules, unchanged):

1. **Quality gates G1–G10** (types, lint, tests, boundaries, migration/SQL/workflow/secret checks, `db:reset` + pgTAP, build and
   bundle check, e2e, a11y/i18n, docs) must be green on real tooling before a release tag. See `docs/integration/A_HANDOFF.md`
   for the table with the exact commands and which of them have actually been executed.
2. **Module import rule:** modules import each other only through `@/modules/<name>` (enforced by `npm run check:boundaries`).
3. **Every change to a shared contract, permission, error code, migration numbering or decision** is recorded in
   `docs/architecture/DECISIONS.md` and `docs/integration/CONTRACT_CHANGES.md`. Migrations 0001–0009 are never edited; use a new migration.
4. **Database rules:** deny-by-default RLS, `SECURITY DEFINER` only in `ops`/`private` with a pinned `search_path`, one-Owner invariant,
   archive freeze, opaque Drive object names, no Drive IDs/URLs/tokens to clients, private data unreadable by every role including Owner.
5. **No secrets** in the repo (placeholders in `.env.example` only); no service-role client in client bundles; the AI never deploys
   and never runs SQL against a real Supabase project.
6. **Honesty rule:** a result may be reported as passing only if the command was actually executed; everything else is "UNVERIFIED".

## What changed between v0.1.0 and v0.1.1 (kept for reference)

| Area                   | Change                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/contracts` | none (byte-identical)                                                                                                                                      |
| `parseJsonBody`        | rejects `application/jsonp`, `application/json-patch+json`, … — clients/tests must send `Content-Type: application/json`                                   |
| In-memory rate limiter | prunes expired windows                                                                                                                                     |
| Migrations 0001–0008   | unchanged                                                                                                                                                  |
| Migration 0009         | `enrollment_integrity` trigger: direct enrollment inserts require an **active** membership of an **approved** user; an ended enrollment cannot be un-ended |
| Planned migrations     | renumbered 0010–0018 (the integration run may renumber the _planned_ ones again; see `docs/architecture/MIGRATION_PLAN.md`)                                |
| `package.json`         | `jsdom`, `@testing-library/react` removed                                                                                                                  |
