# SYSTEM_ARCHITECTURE.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/SYSTEM_ARCHITECTURE.md` · Git: `docs/architecture/SYSTEM_ARCHITECTURE.md`
> Version 0.1 · 2026-12-10

**Evidence basis.** Built only from the 25 supplied documents. The GitHub repository and Supabase project were **not inspected**. Every folder, file, and table name below is a **proposal**, not an observed fact.

Legend: **[C]** confirmed requirement · **[R]** technical recommendation · **[A]** assumption · **[D]** unresolved, see `OPEN_DECISIONS_REGISTER.md`.

---
## 1. System overview [C]+[R]
One Next.js (App Router) deployment. Supabase provides Postgres, Auth, Realtime. Google Drive holds file bytes. All business rules are enforced in three layers, none of which trusts the UI:

1. **Application layer** — server-only services run the authorization pipeline (§5).
2. **Database layer** — RLS for client-reachable access; constraints and triggers for invariants that must hold even for the service role (the service role bypasses RLS).
3. **Audit layer** — append-only `audit_events`.

```mermaid
flowchart LR
  B[Browser<br/>React UI] -->|cookie session| N[Next.js server<br/>Route Handlers / Server Actions]
  N -->|user JWT, RLS applies| P[(Supabase Postgres)]
  N -->|service role, ops functions only| P
  N -->|OAuth, server-side only| G[Google Drive]
  B -.->|resumable upload URI, bytes only| G
  B <-->|Realtime: signal-only| P
  J[Scheduler] --> N
```

## 2. Proposed repository tree [R] — *proposal, not inspected*
```
classora/
├─ .github/
│  ├─ CODEOWNERS                    # Member 1 owns /supabase, /src/platform, /src/shared, /docs/architecture
│  ├─ pull_request_template.md      # from PR_REVIEW_CHECKLIST.md
│  └─ workflows/                    # ci.yml, db-tests.yml, security.yml
├─ docs/
│  ├─ architecture/                 # this approved package (single source of truth)
│  ├─ proposals/                    # member schema/API/permission proposals (input to Member 1)
│  ├─ runbooks/                     # owner-bootstrap, restore-drill, incident, rollback
│  └─ reports/                      # PROGRESS_REPORT_*.md
├─ public/brand/                    # logo.svg, logo.png, favicon.ico  (supplied by Owner)
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                   # Member 1 ONLY (see DATABASE_SCHEMA.md §Migration plan)
│  ├─ tests/                        # pgTAP: RLS, constraints, bootstrap
│  └─ seed/                         # dev-only synthetic data; never real student data
├─ src/
│  ├─ app/                          # routing only; no business logic
│  │  ├─ (public)/                  # login, register, forgot/reset password
│  │  ├─ (onboarding)/              # pending, rejected, suspended, disabled status pages
│  │  ├─ (app)/                     # approved-only shell: dashboard, classroom, learning, notes,
│  │  │                             #   files, chat, schedule, notifications, admin, archive
│  │  └─ api/v1/<module>/…          # thin adapters over services
│  ├─ modules/
│  │  ├─ identity/        (M2)  ├─ classroom/      (M2)
│  │  ├─ learning/        (M3)  ├─ notes/          (M3)  ├─ administration/ (M3)
│  │  ├─ files/           (M4)  ├─ archive/        (M4, lifecycle contract with M1)
│  │  ├─ communication/   (M5)  ├─ schedule/       (M5)  └─ notifications/  (M5)
│  ├─ platform/                     # M1: cross-cutting server infrastructure
│  │  ├─ authz/  audit/  supabase/  http/  jobs/  events/  config/  logging/  rate-limit/
│  └─ shared/                       # M1: contracts, ui kit, i18n, utils (no server secrets)
│     ├─ contracts/  ui/  i18n/  db/ (generated types)  utils/
├─ messages/                        # en.json, my.json (UI strings)
├─ tests/                           # e2e (Playwright), security scenarios
├─ scripts/                         # dev tooling only; no production secrets
├─ ENVIRONMENT_VARIABLES.example → .env.example
└─ tsconfig.json  eslint.config.mjs  prettier.config.mjs  vitest.config.ts  playwright.config.ts
```
Inside every module:
```
modules/<name>/
├─ index.ts          # the ONLY file other code may import (public API)
├─ contracts/        # zod schemas + inferred types + DTOs (re-exported via index.ts)
├─ server/           # services, repositories, policies   (first line: import 'server-only')
├─ ui/               # components, hooks (client-safe)
├─ __tests__/
└─ README.md         # responsibilities, public API, events emitted/consumed, env names
```

## 3. Module boundaries and import rules [R] (enforced by lint, not by trust)
| # | Rule |
|---|---|
| IR-1 | `app/` imports only module `index.ts`, `platform`, `shared`. No business logic in `app/`. |
| IR-2 | `modules/*` may import `platform`, `shared`, and **other modules only via their `index.ts`** and only along the edges in §4. |
| IR-3 | `platform/*` imports only `shared`. `shared/*` imports nothing project-internal except its own folders. |
| IR-4 | No module queries another module's tables. Use that module's service, or a documented DB view/function listed in `SHARED_CONTRACTS.md`. |
| IR-5 | Cross-module notifications go through the in-process event contract (`platform/events`), never by importing `notifications` (prevents cycles). |
| IR-6 | The service-role client lives only in `platform/supabase/service-client.ts` (`server-only`). Only `platform/**` and files named `ops-*.ts` on an allow-list may import it. |
| IR-7 | Client components import only `contracts/`, `ui/`, `shared/`. Anything under `server/` is unreachable from the browser bundle. |
| IR-8 | Enforcement: `eslint-plugin-boundaries` or `dependency-cruiser` rules in CI; a violation fails the build. |
| IR-9 | File access by other modules' references (lesson resources, submission files, message attachments) uses the `FileReferenceResolver` interface in `shared/contracts` that each module registers, so `files` never imports those modules (no cycle). |

## 4. Module dependency map [R]
```mermaid
flowchart TD
  shared[shared / platform<br/>Member 1] --> identity
  identity[identity M2] --> classroom[classroom M2]
  classroom --> files[files M4]
  identity --> files
  classroom --> learning[learning M3]
  classroom --> notes[notes M3]
  classroom --> communication[communication M5]
  classroom --> schedule[schedule M5]
  files -. "FileReferenceResolver (registered by)" .- learning
  files -. registered by .- communication
  files -. registered by .- notes
  files --> archive[archive M4]
  classroom --> archive
  learning --> administration[administration M3]
  identity --> administration
  classroom --> administration
  learning -- domain events --> events{{platform/events}}
  schedule -- domain events --> events
  communication -- domain events --> events
  events --> notifications[notifications M5]
  classDef m1 fill:#eef,stroke:#446;
  class shared,events m1;
```
Solid arrows = import allowed (public API only). Dotted = runtime registration (no import). **No cycles.**

## 5. Authorization pipeline for every protected operation [C]+[R]
1. Resolve session with the server-verified user lookup (`supabase.auth.getUser()`), never trust decoded cookies alone. [R]
2. Load `AuthContext {userId, role, accountStatus, permissions[]}` from the database (not from JWT claims or client input), memoized per request only. [R]
3. Gate: `accountStatus === 'approved'` unless the route is on the onboarding allow-list (`PERMISSION_MATRIX.md` §2). [C]
4. Resource rule: module policy function `can(ctx, action, resource)` (ownership, participation, year eligibility, archive read-only). [C]
5. Execute through the **user-scoped Supabase client** (RLS applies) by default; use an `ops.*` function through the service client only for the operations listed in `RLS_POLICY_DESIGN.md` §6. [R]
6. Emit audit event for sensitive actions (`AUDIT_AND_RETENTION_POLICY.md` §2). [C]
7. Return the standard envelope (`API_CONTRACTS.md` §1). [R]

> Middleware may refresh sessions and redirect, but **must not be the only authorization point**: Next.js middleware-bypass vulnerabilities have been published before, and `MP §3/§9` already forbids UI-only enforcement. Checks live in the service layer and database. [R]

## 6. Cross-cutting conventions [R]
**TypeScript.** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `isolatedModules`. ESLint: `no-explicit-any` (error; exceptions need a `// justified:` comment reviewed by Member 1), `no-floating-promises`, `no-misused-promises`, `consistent-type-imports`, boundaries rules. Branded ID types (`UserId`, `AcademicYearId`…). DB types are generated from migrations into `src/shared/db/database.types.ts` and never hand-edited.

**Validation.** Zod at every trust boundary (request bodies, query strings, env, Drive/Supabase responses that drive logic). Schemas live in `contracts/`; TypeScript types are `z.infer` — one definition, no parallel interfaces. Reject unknown keys on write schemas (`.strict()`) to block mass assignment.

**Errors.** Services return `Result<T, AppError>`; adapters map to the envelope. Only `AppError` codes from `SHARED_CONTRACTS.md` reach clients. Unexpected exceptions → `INTERNAL`, generic message, `requestId` for correlation. For resources the caller may not know exist, return `NOT_FOUND` rather than `FORBIDDEN` (no existence oracle).

**Logging.** Structured JSON, `requestId`, `userId` (UUID only). Redaction list: `authorization`, `cookie`, `password`, `token`, `refresh_token`, `client_secret`, upload session URIs, message/note bodies, Drive file IDs. Never log request bodies by default.

**Configuration.** One zod-validated module `platform/config` (`serverEnv`, `publicEnv`); the process fails fast on missing/invalid values. Only `NEXT_PUBLIC_*` values are browser-visible. Names/placeholders: `ENVIRONMENT_VARIABLES.example`.

**Testing.** Vitest (unit/service), React Testing Library (components), Playwright (e2e + security scenarios), pgTAP via `supabase test db` (RLS, constraints, bootstrap, immutability). A **contract test** asserts that `PERMISSION_KEYS` in TypeScript equals `permission_catalog` rows and that enums match DB enums. Each protected endpoint has at least one *allowed* and one *denied* test per role/status. Coverage floor proposal: 90 % for `platform/authz` and `platform/audit`, 80 % elsewhere **[A]**. Do not report tests as passed unless run.

**Formatting.** Prettier + ESLint, pnpm, Node LTS via `.nvmrc` **[A]**, Conventional Commits.

**Caching [C].** Public static assets: versioned, long-cache. Everything authenticated: `Cache-Control: private, no-store`; no shared CDN cache on `/api/*` or personalized pages.

**Internationalization [C]+[R].** `en` and `my` message catalogs; Unicode Myanmar text only (Zawgyi not supported) **[A]**; locale stored on profile; fonts that cover Myanmar script; design tokens avoid fixed-width text assumptions.

## 7. Shared UI shell (Member 1) [C]+[R]
- Layout: floating top bar (logo, language, theme, user menu) + floating bottom navigation on mobile; side navigation on desktop; breakpoints mobile < 640, tablet 640–1023, desktop ≥ 1024 **[A]**.
- Logo: `<BrandLogo/>` loads `/brand/logo.svg` → `/brand/logo.png` → text wordmark fallback. Never altered.
- Themes: CSS variables (`--color-*`) with light/dark sets, persisted per user; no purple gradients.
- Icons: one library (decision D-032, recommendation `lucide-react`); no emoji.
- Selection rule: global `user-select: none` + `-webkit-touch-callout: none` + `img { -webkit-user-drag: none }` on ordinary content; opt-in `data-selectable` and native inputs/textareas/code keep selection.
- Required states: `<LoadingState/> <EmptyState/> <ErrorState/> <PermissionDenied/> <SuccessToast/>` provided by `shared/ui`; modules must use them.
- Status pages for non-approved accounts live in `(onboarding)` and show no classroom data.

## 8. Git, branches, pull requests, review [C]+[R]
- Branches: `feat/<module>/<topic>`, `fix/<module>/<topic>`, `docs/<topic>`; short-lived, branched from `main`.
- `main` protected: PR required; required status checks (lint, typecheck, unit, build, db-tests); ≥ 1 approval; **Member 1 approval required** for `supabase/**`, `src/platform/**`, `src/shared/**`, `docs/architecture/**` (CODEOWNERS); dismiss stale approvals; resolve conversations; no force-push; squash merge. Whether branch protection is available on the repository's current GitHub plan must be verified (D-030).
- Members 2–5 never commit migrations. They file `docs/proposals/<module>-schema-<topic>.md`; Member 1 merges into numbered migrations.
- Production deploy: manual promotion approved by Member 1 after staging smoke tests.
- Member 1's own PRs: need a second reviewer or documented self-review plus green required checks (D-030).
- Review checklist: `PR_REVIEW_CHECKLIST.md`.

## 9. Architectural principles (summary) [R]
1. One source of truth per fact (see `DATABASE_SCHEMA.md` §Duplicate-source review).
2. Authorization is data-driven and server/DB-enforced; UI mirrors it for UX only.
3. Invariants that must survive the service role live in constraints/triggers.
4. Privileged operations are narrow, named, audited database functions — not free-form service-role queries.
5. Private content has no admin read path (not even an "emergency" one) unless the Owner approves a separately designed policy.
