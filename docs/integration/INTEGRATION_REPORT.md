# INTEGRATION_REPORT - Classora Integration Candidate v0.1.2 (CANDIDATE, not a release)

## 1. Input packages (all 8 inner ZIPs passed `unzip -t`)
Outer `Codes.zip` sha256 `fc48a10d0a722342782fc33efd5d3be4a09bcb5ac4c3e0d842c3bc0edb628937`. Inner ZIPs:

| ZIP | sha256 | Role |
|---|---|---|
| classora-foundation-v0.1.1-stabilized.zip | `f261c3e508576b5715df45dfc95cf560a6a4576e86cc082e8d1f74cbb5941b4d` | **Baseline** |
| Classora-Member-2-Delivery.zip | `6cf6fa5fea05bb943a5abc91ca277c7e1105ba2f040243dbc37b4e6ec74333f2` | Member 2 (files nested under `Classora-Member-2-Delivery/classora`) |
| Classora-Member-3-Implementation.zip | `b955d01227291b0651d2dfb0c2e80aee6abeaac24bbf9861868a2ee1e7a8c7ca` | Member 3 |
| Classora-Member-4-Implementation.zip | `5c010b1b408f5672213e1933d24bc0f2b163c392f030ef62094e457e6d974aeb` | Member 4 |
| Classora-Member-5-Implementation.zip | `f1c23dc218595d78b134fad8800f597ff4b21f768bead72f0969540412e82663` | Member 5 |
| classora-foundation-v0.1.0.zip | `f3d6033478d8ca70c38a77f83eb6a08c3e6ff4dcefad027aa1c2da3a42e52584` | Comparison only |
| classora-foundation-v0.1.1.zip | `9a6a50cd369a1a38204f546a6b61e370e5e4b35ab54722aa03c8e36a203fb580` | Comparison only |
| Classora-Integration-Merge-Candidate-v0.1.1.zip | `930ed7ddc8e972264b3c73442fe6e74eec4c8f347dacd30f3d060a51562d4619` | Earlier merge; compared, not used as base |


## 2. Baseline findings
- Stabilized vs v0.1.0: 18 modified, 12 added files (workflows, `package.json`, `vitest.config.ts`, rate-limit/validate, SQL lint, migration `..009_foundation_corrections.sql`, docs).
- All four member packages were built on **v0.1.0**; none of them modifies any Foundation file (0 modified vs v0.1.0). So the merge is purely additive. The 18 stabilized changes are kept as baseline.
- No path is added by two members except `src/modules/.gitkeep`. Members 3 and 5 shipped a `.git` directory (50 and 329 files): **excluded**.

## 3. Integrated (added files, excluding the above)
Member 2: 90 files. Member 3: 100. Member 4: 99. Member 5: 74. Total 363 added onto 169 baseline files = **532** (byte-identical to the earlier Merge Candidate's content apart from its `INTEGRATION_STATUS.md`, `m2.patch`, `m4.patch`, which are not carried). Integration order followed: 2, 3, 4, 5 (no conflicts at any step).

## 4. Changes made on top of the merge (all Member 4/5 owned areas; no protected path touched)
Modified (25): `src/app/page.tsx`; archive `ports.ts`, `service.ts`, `service.test.ts`; drive `connection.test.ts`, `errors.ts`, `http/handlers.ts`, `index.ts`, `oauth/connection-service.ts`, `oauth/token-provider.ts`, `testing/memory.ts`, `types.ts`; files `domain/access.test.ts`, `http/routes.ts`, `http/routes.test.ts`, `schemas.ts`, `service/files-service.ts`, `service/files-service.test.ts`, `testing/kit.ts`, `types.ts`, `ui/FilesPage.tsx`, `ui/api.ts`, `ui/messages.ts`, `ui/useUploads.ts`; schedule `index.ts`.
Added (10 + this documentation): `drive/routing/storage-router.ts`, `drive/testing/storage.ts`, `drive/personal-drive.test.ts`, `files/domain/storage-policy.ts`, `files/service/storage-routing.test.ts`, `schedule/home-feed.ts`, `home-catalog.ts`, `home-feed.test.ts`, `ui/HomeTags.tsx`, `ui/home-tags.module.css`.
Deleted: none. No test removed; existing tests were **edited** to the new policy (see 6).

## 5. Shared contract changes
**None.** `src/shared/contracts/**` is untouched. `InitUploadRequest` (strict, no privacy) is extended **inside the files module** as `InitUploadWithPrivacyRequest`. Canonical ids (`UserId`, `FileId`, ...) unchanged. Public API change: `POST /files/uploads` now requires `privacy` (breaking for existing clients; the only client is the in-repo UI, updated).
Module API changes: `DriveConnectionStore` gained `getActiveFor`/`getById` (`getActive` kept); `DriveConnectionRecord` gained required `kind`, `ownerUserId`; `FilesServiceDeps.drive` replaced by `router`; `StoredFile` gained `storage`; `SourceFileRef.storageType?` (optional).

## 6. Existing tests that were edited (not removed)
`files-service.test.ts`, `access.test.ts`, `routes.test.ts`: request builders gained `privacy`; Drive-mechanics tests now upload with `privacy:'shared'` (Owner Drive); the INV-09 test now asserts a private upload does **not** inherit a shared folder's visibility; the rename/visibility test now asserts the new `files.storage_mismatch` rule instead of private<->shared switching. `connection.test.ts`: fixture gained the new required fields. These edits follow from the new policy, not from making tests pass.

## 7. Home Page
`src/app/page.tsx` (Foundation placeholder) now renders `HomeTagsScreen` for approved viewers (`loadViewer`), else the previous landing text. Tags come from one data-driven loop; each is a button with `aria-expanded`, expands/collapses details; times use `Asia/Yangon`; en/my text. Schedule data comes from the existing events API. **Announcement tags depend on an endpoint that does not exist** (see Missing) and show "could not be loaded".

## 8. Dependency changes
None in `package.json`. Undeclared: `@testing-library/react` is imported by 3 UI tests (Archive/Drive/Files pages) but is not in `package.json`, and Vitest runs with `environment: node` (no jsdom/happy-dom). Needs a decision (Member 4 and 5 raised the same item).

## 9. Unresolved conflicts / decisions: see `CONFLICT_REPORT.md`. Not-run checks: `VERIFICATION_REPORT.md`.
