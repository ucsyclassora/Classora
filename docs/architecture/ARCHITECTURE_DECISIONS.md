# Classora v1 — Architecture Decisions

Status legend: **Approved** (Owner-approved baseline), **Mandatory** (non-negotiable gate), **Implemented**
(realised in the foundation slice), **Clarification** (found during implementation; see `DECISIONS.md`).

| ADR     | Decision                                                                                                | Status                 | Where it lives                                         |
| ------- | ------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------ |
| ADR-001 | Modular monolith: one Next.js App Router deployment; no microservices in v1.                            | Approved               | `src/app`, `src/modules`, `src/platform`, `src/shared` |
| ADR-002 | Supabase PostgreSQL/Auth/Realtime; Google Drive stores file bytes; Supabase stores metadata/references. | Approved               | `supabase/`, files module (Account 4)                  |
| ADR-003 | Exactly one classroom; no multi-school/multi-tenant design.                                             | Approved               | `classroom` singleton table (`id = 1`)                 |
| ADR-004 | Server-side authorization **plus** PostgreSQL RLS; UI hiding is not security.                           | Mandatory, Implemented | `platform/authz`, RLS in every migration               |
| ADR-005 | Supabase Auth owns credentials/sessions; SSR cookie session; no manual password/refresh-token storage.  | Mandatory, Implemented | `platform/supabase/*`, `middleware.ts`                 |
| ADR-006 | Account 1 owns the canonical schema and all migrations and their order.                                 | Approved               | `supabase/migrations`, `scripts/check-migrations.mjs`  |
| ADR-007 | Account 1 schema/table vocabulary is canonical over member proposals.                                   | Approved               | `CANONICAL_RECONCILIATION.md`                          |
| ADR-008 | Google Drive stays disabled until the Owner configures credentials.                                     | Approved               | `getDriveStatus()` all-or-nothing env rule             |
| ADR-009 | UTC persistence; classroom display/default timezone `Asia/Yangon`.                                      | Approved, Implemented  | `CLASSROOM_TIMEZONE`, `formatInstant`                  |
| ADR-010 | Archive needs verified backup + restore test, 2-month retention, Owner approval, never auto-delete.     | Approved               | later migrations (0013) + Account 4                    |
| ADR-011 | In-app notifications only; no email/push in v1.                                                         | Approved               | notifications (Account 5)                              |
| ADR-012 | No production deployment or production SQL execution in the coding stage.                               | Mandatory              | CI has no deploy job; runbooks say local only          |

## Implementation-level decisions made in the foundation slice

| ADR     | Decision                                                                                                                                                                                                                                                                | Rationale                                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| ADR-013 | **Deny by default.** Every public table is created through `private.harden_table()` (RLS on, all client privileges revoked); migrations grant the minimum explicitly. Default privileges are _not_ trusted.                                                             | RLS design §2; Supabase defaults grant broadly.                                                                |
| ADR-014 | **Role/status live only in `profiles`**, changeable only by `ops.*` functions. A SECURITY INVOKER guard trigger compares `current_user` to the owner of schema `ops`; column privileges also exclude those columns.                                                     | Prevents client self-promotion even with a stolen service key used via PostgREST.                              |
| ADR-015 | **`ops.*` returns `{ok, data}` / `{ok:false, code, message}`** instead of raising for authorization denials.                                                                                                                                                            | A raised exception rolls back the `denied` audit row; returning commits it. Maps 1:1 to `Result<T, AppError>`. |
| ADR-016 | **Archived years are read-only for every caller** via `private.block_if_year_archived()` triggers (also binds service role and ops).                                                                                                                                    | INV-08; service-role-proof.                                                                                    |
| ADR-017 | **Authorization context is resolved in the database** (`public.get_my_auth_context()`), never from JWT claims or user metadata. Only `amr` timestamps are read, solely for re-auth freshness.                                                                           | Prevents client-trusted role claims.                                                                           |
| ADR-018 | **One authorization source of truth**: `private.effective_permissions()` (SQL). TypeScript only checks set membership; the catalog is mirrored in `auth.ts` and a CI test asserts SQL ⇄ TS equality.                                                                    | No drift between layers.                                                                                       |
| ADR-019 | **Static boundary enforcement** is a dependency-free script (`check-boundaries.mjs`) in addition to ESLint `no-restricted-imports`: layer rules IR-1…IR-3, service-client confinement IR-6, and "no client bundle reaches server-only code" IR-7 via import-graph walk. | Runs before dependencies install; unit-tested with fixtures.                                                   |
| ADR-020 | **npm** is the package manager (the prompt's `npm run …` commands); Node 22 (`.nvmrc`).                                                                                                                                                                                 | Matches acceptance criteria.                                                                                   |
| ADR-021 | `ops` is exposed in the Data API schema list **only** so the server can call it with the service role; `EXECUTE` is revoked from `anon`/`authenticated`/PUBLIC. `ops.bootstrap_owner` has no grant to anyone but the schema owner. `private` is never exposed.          | Required by supabase-js `.schema('ops').rpc()`.                                                                |

## Explicitly not decided here (see `OWNER_APPROVAL_CHECKLIST.md`)

Open items D-004 (scheduler), D-012 (production rate-limit store), D-026 (directory fields), D-029
(status-transition edge cases), D-034 (audit hash chain), D-036 (grant matrix review), CSP policy,
Burmese copy review.
