# Classora v1 — Implementation sequence (maintained)

## Stage 0 — frozen baseline ✅

Owner-approved Decision Sheet 01. Contract clarifications are recorded in `DECISIONS.md`.

## Stage 1 — Account 1 foundation ✅ (this slice — tag `foundation-v0.1.1` only after the mandatory gates A1–A11 pass)

Delivered: repo skeleton; strict TypeScript; lint/format/test/Playwright scaffolding; CI workflows;
boundary/migration/secret checks; `src/shared/contracts`; `src/platform/{config,logging,http,supabase,authz,audit,events,jobs,idempotency,rate-limit,testing}`;
shared UI shell + EN/MY + light/dark + selection rule; migrations **0001–0009** with pgTAP tests;
Owner-bootstrap runbook; integration contract; handoff report.

Status of migration plan (see `MIGRATION_PLAN.md`):

| #         | Content                                                                                                                                                            | State                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 0001–0009 | extensions/privileges, enums, profiles, audit, ownership, permissions+account ops, idempotency+jobs, classroom/years/memberships/subjects/enrollments, corrections | **written** (local; not yet executed — see handoff)                |
| 0010–0018 | files, learning, notes, communication, schedule/notifications, archive+deletion, final RLS/grant audit, scheduler                                                  | **planned** (Stage 3, as each module's access rules are confirmed) |

## Stage 2 — parallel modules (Accounts 2–5)

Start only after the Owner approves the foundation handoff. Account 2 can begin immediately (all identity/classroom tables and ops exist). Accounts 3–5 build against the shared contracts and test doubles; their tables arrive as Account 1 delivers 0009+ (request them early — see `INTEGRATION_CONTRACT.md` §7).

## Stage 3 — integration

Owner reviews each handoff and diff; one PR per module; Account 1 resolves boundary/type/RLS gaps and owns migration edits.

## Stage 4 — test and harden

Unit/service/component tests; DB constraint/RLS tests; authorization-matrix tests; Playwright E2E. Verify: pending signup, email confirmation, Owner bootstrap runbook, privilege-escalation prevention, private-data isolation, archive read-only, file authorization, chat privacy, immutable versions, deletion approval gates.

## Stage 5 — deployment readiness

Domain, hosting, Supabase plan, scheduler (D-004), backups, SMTP/CAPTCHA, privacy/minors/legal review, Google OAuth, CSP. Deployment runbook and cost review. **No production use before explicit Owner approval.**
