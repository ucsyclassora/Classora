# CONFIRMED_REQUIREMENTS.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/CONFIRMED_REQUIREMENTS.md` · Git: `docs/architecture/CONFIRMED_REQUIREMENTS.md`
> Version 0.1 · 2026-12-10 · Prepared by Claude for Member 1 (Owner/Architect/Integrator)

**Scope of this file:** confirmed product rules only — each one copied or directly derived from the supplied documents, with its source. Technical recommendations, assumptions, and unresolved questions are **not** here (see `ARCHITECTURE_DECISIONS.md`, `REVIEW_FINDINGS.md`, `OPEN_DECISIONS_REGISTER.md`).

Source codes: **MP** = `01-Master-Prompt/MASTER_PROJECT_PROMPT.md` (§ number) · **SR** = `00-Shared/SHARED_PROJECT_RULES.md` (§) · **M2–M5** = Member prompts · **MR** = `08-Database-Migrations/MIGRATION_RULES.md` (rule #) · **UX** = `09-UI-UX/UI_UX_REQUIREMENTS.md` · **AD** = `02-Architecture/ARCHITECTURE_AND_DATABASE_DESIGN_PROMPT.md` · **PO** = Owner statements in the task prompt.

## 1. Product and technology
| ID | Requirement | Source |
|---|---|---|
| REQ-001 | Exactly one classroom. Not multi-school, not multi-tenant. No school/tenant abstractions without Owner approval. | MP §1, SR §2 |
| REQ-002 | Stack: Next.js App Router, React, TypeScript, Supabase (PostgreSQL, Auth, Realtime), Google Drive for file bytes, GitHub monorepo. | MP §2, SR §1 |
| REQ-003 | Modular monolith: one application/deployment, separated internal modules. No microservices. | MP §2, §11 |
| REQ-004 | Stack changes require explanation (reason, alternatives, cost/security impact) and Owner approval. | MP §2 |
| REQ-005 | Vercel is a *proposed* hosting direction only; plan terms, limits and commercial-use eligibility must be verified before production. | MP §2, SR §1 |

## 2. Roles, statuses, authorization
| ID | Requirement | Source |
|---|---|---|
| REQ-010 | Roles: `owner`, `senior_admin`, `admin`, `member`. No teacher role. | MP §3 |
| REQ-011 | Account statuses `pending`, `approved`, `rejected`, `suspended`, `disabled` are separate from roles. | MP §3 |
| REQ-012 | Exactly one Owner; multiple Senior Admins allowed. | MP §3 |
| REQ-013 | Owner appoints Senior Admins and retains ultimate authority. | MP §3 |
| REQ-014 | Owner and Senior Admins may configure Admin permissions **within bounded authority**. | MP §3 |
| REQ-015 | Senior Admins cannot grant themselves higher privileges, alter Owner permissions, appoint/remove/replace the Owner, or acquire Owner authority. | MP §3, SR §2 |
| REQ-016 | Privilege changes and other sensitive administrative actions are audited. | MP §3, SR §2–3 |
| REQ-017 | Frontend role checks are never sufficient; enforce on the server **and** in database policies. | MP §3, §9 |
| REQ-018 | Exactly-one-Owner is enforced by database-backed controls (constraints + protected server-side transactions/functions). | M1, M2 |
| REQ-019 | Owner bootstrap must be explicitly designed, reviewed and tested; never hardcode Owner email/password; never trust a client-supplied role; document recovery safeguards. | MR #11, M1 |

## 3. Registration and access
| ID | Requirement | Source |
|---|---|---|
| REQ-020 | Open registration. No invitation code. | MP §4 |
| REQ-021 | Every new account starts `pending`, role `member`; registration can never create Owner/Admin. | MP §4, M1, M2 |
| REQ-022 | Protected features require `approved` status plus server-side authorization. Supabase auth success ≠ classroom approval. | MP §4 |
| REQ-023 | Rejected, suspended and disabled accounts are denied protected access. | MP §4 |
| REQ-024 | Pending users may access only explicitly permitted onboarding/account pages. | M2 |
| REQ-025 | A user cannot choose their own role/status, approve themselves, or exceed their authority. | M2 |
| REQ-026 | Supabase Auth owns credentials and sessions; no custom sessions table unless justified; never store passwords. | MP §8, SR §3, AD |
| REQ-027 | SSR cookie sessions (`@supabase/ssr` or equivalent); session refresh; logout; "Remember Me"; shared-device mode with no persistent sign-in; logout from all devices where supported; no tokens in localStorage. | MP §8 |

## 4. Communication, learning, notes
| ID | Requirement | Source |
|---|---|---|
| REQ-030 | Chat types: one class-wide group, subject groups, private one-to-one. | MP §5 |
| REQ-031 | Messages persisted in PostgreSQL; Realtime is delivery only. ~30 messages initial window; cursor pagination; subscribe only to active conversation. | MP §5, M5 |
| REQ-032 | Conversation membership enforced on every read/write; private conversation has exactly two distinct members and cannot be duplicated by a race. | MP §5, M5 |
| REQ-033 | Private chats and private notes are never automatically visible to administrators or Owner. | SR §2, M3, M5 |
| REQ-034 | Private messages never exposed through shared caches; notifications must not leak private content unless product policy explicitly allows. | MP §5, M5 |
| REQ-035 | Lessons are linked to a correct academic year + subject; draft/published states. | M3 |
| REQ-036 | Assignments have due date, max score, status, publish/close controls. | M3 |
| REQ-037 | One submission per user per assignment; each resubmission creates an immutable new version. | M3 |
| REQ-038 | Grades tie to a specific submission version, keep revision history, and are bounded by assignment max score. | M3 |
| REQ-039 | Notes: private/shared/class visibility with explicit share permissions; admins/Owner have no blanket access. | M3 |

## 5. Academic years, archive, backup, deletion
| ID | Requirement | Source |
|---|---|---|
| REQ-040 | Only one active academic year at a time. | M2 |
| REQ-041 | Academic-year membership history is preserved; account approval is distinct from year membership. | MP §6, M2 |
| REQ-042 | Members may access only their own eligible historical-year content, never other users' private content. | MP §6, SR §2 |
| REQ-043 | Archived content is read-only. Archive permissions rest on historical membership/authorization snapshots, not only current membership. | MP §6 |
| REQ-044 | Lifecycle: archive → complete backup (DB data + Drive files) → verify completeness/integrity → restore test → retain **2 months after successful verification AND restore test** → explicit Owner approval → permanent deletion. | MP §6, SR §2 |
| REQ-045 | Failed verification or restore test ⇒ retention countdown does not start. | MP §6, SR §2 |
| REQ-046 | Expiry never auto-deletes. Permanent deletion always requires explicit Owner approval and audited execution. | MP §6, M4 |
| REQ-047 | Archive/backup/verification/deletion history is preserved. | M4 |

## 6. Files and Google Drive
| ID | Requirement | Source |
|---|---|---|
| REQ-050 | Google Drive stores bytes; Supabase stores metadata, ownership, permissions, versions, Drive identifiers. | MP §7 |
| REQ-051 | No reliance on public Drive links for private files; authorize server-side before any access/download. | MP §7, M4 |
| REQ-052 | Large uploads: server creates/authorizes a resumable upload session; browser may upload directly to Drive; large bodies are not proxied through serverless functions. | MP §7, M4 |
| REQ-053 | No extraction of large ZIPs in serverless functions; ZIPs preserved intact initially. | MP §7 |
| REQ-054 | OAuth refresh tokens are encrypted and server-side only; never in browser, Git, logs or prompts. Project-controlled Google connection; least-privilege scopes. | MP §7, M4 |
| REQ-055 | Upload completion (size, MIME type, ownership, metadata) is verified before metadata is trusted. | M4 |

## 7. Security, engineering, UX
| ID | Requirement | Source |
|---|---|---|
| REQ-060 | RLS enabled and tested on every exposed table; sensitive approval/role/permission/ownership changes are server-controlled. | MP §9, AD |
| REQ-061 | Any `SECURITY DEFINER` function: fixed safe `search_path`, minimal grants, explicit authorization checks, reviewed for escalation. | MP §9, AD |
| REQ-062 | Service-role key, OAuth secrets, refresh tokens, passwords, `.env` files never appear in client code, Git, logs, prompts or reports. `.env.example` has placeholder names only. | MP §9, SR §3 |
| REQ-063 | No shared-cache of passwords, tokens, private chats, private files, sensitive data. Public static assets may be cached with versioning/revalidation. | MP §9–10 |
| REQ-064 | TypeScript strict; avoid `any`; feature branches and PRs; no direct commits to `main`; Owner is final integrator and approves production deployment. | SR §4, MP §11 |
| REQ-065 | Project Owner is the single migration owner; members may only *propose* schema changes; no migrations are written/executed until the Owner approves schema, constraints, indexes, grants, RLS and sequence. | MR #1–2, #12, SR §4 |
| REQ-066 | Destructive/data-transforming migrations document preconditions, row-count impact, backup, verification queries, forward-recovery. | MR #13 |
| REQ-070 | Responsive mobile/tablet/desktop; Burmese + English; light + dark themes; floating top/bottom nav where appropriate. | UX, MP §10 |
| REQ-071 | No purple gradients; no emoji as interface icons; one consistent icon library. | UX |
| REQ-072 | Official logo supplied by Owner; loaded from `public/brand/` with fallback; never invented/replaced. | UX, ASSET_GUIDE |
| REQ-073 | Suppress ordinary long-press selection and image dragging, while preserving selection in inputs, textareas, code, and explicitly selectable content. | UX, SR §2 |
| REQ-074 | Provide loading, empty, error, success and permission-denied states; accessible labels, keyboard navigation, contrast. | UX |
| REQ-075 | Never promise uninterrupted access or VPN-free availability in Myanmar. | SR §2, deployment prompt |
| REQ-080 | Definition of done includes server authorization, RLS coverage, validation, tests, responsive/accessible UI, audit trail, docs/migration notes, no leaked secrets. | MP §13 |
| REQ-081 | Do not claim inspection, tests, commits, deployment, or file reads that did not happen. | SR §6, §8 |

## 8. Owner-confirmed setup state (from the task prompt)
| ID | Fact | Source |
|---|---|---|
| SET-01 | Private GitHub repository `classora`, Supabase project, Drive folders exist; Supabase Email Auth, signup and Confirm Email are enabled. | PO |
| SET-02 | Both ZIP archives are extracted into Drive. Do not ask the Owner to repeat setup. | PO |
| SET-03 | The repository and Supabase project were **not** accessible to the assistant; nothing in this package claims they were inspected. | PO + this review |
