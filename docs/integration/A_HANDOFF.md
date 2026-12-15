# A_HANDOFF — Account A (Backend / Data / Platform)

**Scope reached:** Phase 0 (base verification, banners) and Phase 1 (contracts + decisions) are complete. **Phases 2–5 are not started.**
This repository is therefore **not releasable** and not a working application yet: no migrations beyond 0010, no persistence adapters for learning/notes/files/drive/archive/communication/schedule/notifications, only 3 API routes mounted.
Resume with `docs/integration/A_PROGRESS.md` ("Next chat starts here").

## Gate table (G1–G10)

| Gate                                | Ran?                                 | Result                                                                                                                                                                            | Command for the Owner                                                                               |
| ----------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| G1 types                            | **no** (real); stub-based `tsc` only | Stub run is not valid (182 diagnostics, 180 at baseline, all from stub gaps plus 2 genuine B-owned fixture/request mismatches, see `A_TO_B_NOTES.md`). **UNVERIFIED**             | `npm install` (commit the lockfile), then `npm run typecheck`                                       |
| G2 lint                             | no                                   | UNVERIFIED                                                                                                                                                                        | `npm run lint`                                                                                      |
| G3 unit/component                   | partly (substitute)                  | 677/677 non-UI tests passed in the Member-2 **shim** (node:test, extended); not real Vitest; UI tests and coverage not run                                                        | `npm run test`                                                                                      |
| G4 boundaries                       | yes                                  | PASS — 398 files                                                                                                                                                                  | `npm run check:boundaries`                                                                          |
| G5 migrations/sql/workflows/secrets | yes (static only)                    | PASS — migrations 10 files, SQL 18 files, workflows 3 files, secret scan 544 files                                                                                                | `npm run check:migrations && npm run check:sql && npm run check:workflows && npm run check:secrets` |
| G6 DB                               | no                                   | UNVERIFIED — migration 0010 and pgTAP 008 have never run against Postgres; pgTAP 001/004 edits (34→35) also unrun                                                                 | `npm run db:reset && npm run db:test` (Docker + Supabase CLI, **local stack only**)                 |
| G7 build                            | no                                   | UNVERIFIED                                                                                                                                                                        | `npm run build && npm run check:bundle`                                                             |
| G8 e2e                              | no                                   | UNVERIFIED (flows not written for the new features)                                                                                                                               | `npm run test:e2e`                                                                                  |
| G9 a11y/i18n                        | no                                   | UNVERIFIED; 5 keys listed in `A_I18N_KEYS_NEEDED.md` await Account B                                                                                                              | —                                                                                                   |
| G10 docs                            | partly                               | obsolete "not approved" banners replaced; README/CHANGELOG/DECISIONS/CONTRACT_CHANGES updated; runbooks, `ENVIRONMENT_VARIABLES.example`, `google-drive-setup.md` not yet written | —                                                                                                   |

## Done

Verified the merge candidate against the original ZIPs (nothing missing); removed `m2.patch`/`m4.patch`; replaced obsolete banners; added the four contract files and applied `patches.md`; permission `announcements.manage` in TS and SQL (migration 0010, pgTAP 008); `InitUploadRequest.sharing/subjectId`; `AttachmentPort`, `MembershipWindowPort`; four new domain events; decisions D-V2-001…005 and P1-01…P1-08.

## Partial / not done

Phases 2–5 (all remaining migrations, adapters, services, composition root, route mounting, `check-api-wiring.mjs`, security tests, runbooks). `lessons`' `lesson_resource` policy still allows `private` visibility (matrix says subject/class only in v2) — to be tightened in Phase 3 together with the upload matrix enforcement. `StoredFile.storageTarget` is optional until the Phase-3 adapters set it.

## Decisions taken / deviations

See `docs/architecture/DECISIONS.md` (section "Integration decisions") and `CONTRACT_CHANGES.md`. Deviation from spec: none intended; the feed merge order is documented in D-V2-001 as the spec requires.

## Owner commands (local machine)

1. `npm install` once and commit `package-lock.json` (CI uses `npm ci`).
2. `npm run check` (or the individual gates above), then `npm run db:reset && npm run db:test` on a **local** Supabase stack. Send back any failures.
3. Never run the migrations against the production project before that (ADR-012).
