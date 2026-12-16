# Classora — Integration Status

**Base:** Foundation v0.1.1-stabilized + Member 2 (Identity/Classroom), Member 3 (Learning/Notes/Administration),
Member 4 (Files/Drive/Archive), Member 5 (Communication/Schedule/Notifications), merged into **one project**.
**Approval:** the Project Owner (sole integrator) has approved the merge and the five v2 features
(`D-V2-001 … D-V2-005`, see `docs/architecture/DECISIONS.md`). Earlier "not approved / do not merge / not production-ready"
statements in the member and foundation documents are superseded by that approval.
**Status:** **integration in progress — not yet released.** "Ready" means every quality gate G1–G10 is green on real
tooling (CI or the Owner's machine); that has **not** been demonstrated yet. Never run the migrations against a production
Supabase project before the Owner has done so locally and reviewed the result (ADR-012; deployment is always the Owner's step).

The live, per-phase state is in `docs/integration/A_PROGRESS.md`; the measured baseline is in `docs/integration/A_BASELINE.md`;
the gate table with exact commands is in `docs/integration/A_HANDOFF.md` once written.

## 1. Source verification (executed in the integration run)

| Check                                                                                   | Result                                                                                                    |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Foundation v0.1.1 files (169) vs candidate                                              | all 169 present, byte-identical                                                                           |
| Member 2 / 3 / 4 / 5 files that are not in Foundation (90 / 100 / 99 / 74) vs candidate | all present, byte-identical (only the `src/modules/.gitkeep` placeholder is intentionally absent)         |
| Foundation-path files that differ in the member ZIPs (18 per member)                    | the identical v0.1.0 → v0.1.1 delta in all four ZIPs; the candidate carries the v0.1.1 versions           |
| `m2.patch` / `m4.patch`                                                                 | were already applied to the tree (reverse `git apply --check` succeeds); the patch files were **removed** |
| Nested `.git` directories                                                               | none in the candidate tree                                                                                |

Details and commands: `docs/integration/A_BASELINE.md`.

## 2. What is still open (work tracked by phase in `A_PROGRESS.md`)

- **Database:** only migrations 0001–0009 exist. Files, learning, notes, communication, schedule, notifications, archive/deletion,
  drive (platform + user scope), announcements, personal notepads, unified attachments, RLS completion, grant audit and the
  (disabled-by-default) scheduler hooks are still to be written (Phase 2).
- **Persistence adapters:** only Identity/Classroom have Supabase adapters (Phase 3).
- **API routes / composition root:** only `health`, `audit-events`, `internal/jobs/run` are mounted (Phase 4).
- **Cross-module decisions** formerly listed as P1 are **decided** (`DECISIONS.md` P1-01…P1-08); their implementation lands with the migrations and adapters. Contracts for the five v2 features (D-V2-001…005) exist in `src/shared/contracts/` (Phase 1 done).
- **Frontend** for the new features and the global shell is Account B's scope (`docs/integration/B_*.md`).
- **Real verification** (`npm ci`/`install`, lint, typecheck, vitest, `next build`, `db:reset` + pgTAP, Playwright) has never
  been run on the combined tree: the sandboxes used so far have no network, Docker or Supabase CLI. These gates are **UNVERIFIED**
  until the Owner (or CI) runs them.

## 3. Honest readiness statement

This repository is a **merged source tree under integration**. It must not be described as verified or production-ready until
the gates in `docs/integration/A_HANDOFF.md` have been executed and are green. No deployment and no SQL against a real Supabase
project has been or will be performed by the AI.
