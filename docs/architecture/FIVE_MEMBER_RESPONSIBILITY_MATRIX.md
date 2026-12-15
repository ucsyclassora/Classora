# Five-member responsibility matrix

| Account                                        | Owns (may edit)                                                                                                                                                                                       | Must not                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **1 — Foundation / Owner / Integrator**        | `supabase/**` (all migrations, order, RLS, tests), `src/shared/{contracts,ui,i18n,db}`, `src/platform/**`, `scripts/**`, `.github/**`, root config, `docs/architecture/**`, integration PR resolution | Implement feature modules                                            |
| **2 — Identity + classroom**                   | `src/modules/identity/**`, `src/modules/classroom/**`, their routes under `src/app/**`                                                                                                                | Create migrations; edit contracts; import another module's internals |
| **3 — Learning + administration UI**           | `src/modules/learning/**`, admin screens that call Account 1 ops via Account 2 ports                                                                                                                  | Same                                                                 |
| **4 — Files, Drive adapter, backup/archive**   | `src/modules/files/**`, `src/modules/archive/**`                                                                                                                                                      | Same; configure OAuth (Owner task)                                   |
| **5 — Communication, schedule, notifications** | `src/modules/{communication,schedule,notifications}/**`                                                                                                                                               | Same                                                                 |

## Cross-cutting rules

- **Contracts change only through Account 1** (`src/shared/contracts`); a module needing a change opens a request, Account 1 records it in `DECISIONS.md` and updates all consumers before merge.
- **Migrations:** modules request tables/columns/policies/functions from Account 1 with the exact access rule. Account 1 writes the SQL and the pgTAP tests.
- **Reviews:** CODEOWNERS enforces the table above. One PR per module; no direct pushes to `main`.
- **Test doubles:** use `@/platform/testing` (`makeAuthContext`, `createRecordingAuditService`, …) instead of copying shared types.

## What each module may import

`@/shared/contracts`, `@/shared/ui`, `@/shared/i18n`, `@/platform/<area>` and `@/platform/<area>/server` (server code only), and other modules **only** through `@/modules/<name>` (the module's `index.ts`). Enforced by `npm run check:boundaries` and ESLint.
