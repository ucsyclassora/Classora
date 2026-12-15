# `learning` module (Member 3)

Lessons, assignments, versioned submissions and grades. Public API: `@/modules/learning` (`index.ts`). Other modules and
`src/app` must not deep-import.

## What is implemented

- **Services** (`services/`): lessons (draft/publish, https-only link resources, file resources via `FilesPort`), assignments
  (draft → published → closed → reopened, late policy, frozen `maxScore`), submissions (immutable versions, idempotent submit,
  server-clock deadline, version cap, resubmission lock after a released grade), grades (one grade per version, append-only
  revisions with reason, explicit release, student sees only the released revision).
- **Ports** (`ports/`): repository interfaces + records; `LearningDeps` (classroom, subjects, files, audit, events, clock).
- **HTTP adapters** (`http/handlers.ts`) for catalog L-1…L-12 — _not mounted_ (Member 1 owns `src/app/api`).
- **UI** (`ui/`): student lesson/assignment/submission/grade views; staff lesson & assignment editors, submissions table,
  review + grading screen. English + Burmese (`i18n/`), CSS Modules on the shared theme tokens, all states.
- **Seam** (`runtime.ts`): `registerLearningDeps(factory)`; until registered everything answers `SERVICE_UNAVAILABLE`.
- **Testing support** (`testing/`): in-memory repositories, fake Classroom/Files/Subject ports, kit. **Not exported** from the index.

## What is NOT implemented

Supabase adapters (no tables exist), file upload UI, submission domain event, per-student reopen. See
`docs/proposals/member-3/OPEN_ITEMS.md`.

## Rules worth knowing

- Deadline: on time up to and including `dueAt`; after it `allow_flagged` (default, D-014) accepts and flags, `block` rejects.
- A released grade on the latest version blocks a new version until the assignment is reopened (U-01).
- Score: exact to 2 decimals, `0 ≤ score ≤ maxScore`; nobody grades their own work.
- All text is NFC-normalized; control characters rejected.

## Run the module's tests

`npx vitest run src/modules/learning` (needs the project dependencies installed).
