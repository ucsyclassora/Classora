# FINAL_MERGE_LOG

Method: throw-away git repo; commit = candidate v0.1.1; branch A = Account A result tree; branch B = Account B result tree; `git merge A` then `git merge B`.

| Item                    | Result                                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Merge A                 | clean (A deleted `m2.patch`, `m4.patch`, edited banners/contracts/tests)                                                                                                                      |
| Merge B                 | 3 textual conflicts: `src/shared/contracts/{errors,events,ports}.ts` → **A's version kept** (B held verbatim copies). `feed/notepad/personal-drive/attachments.ts` were byte-identical to A's |
| i18n catalogs           | no key overlap problem; `en`/`my` both 222 keys after this run; A's 5 error keys were already present in B's catalog                                                                          |
| `package.json`          | A's; no new dependencies; version → `1.0.0-rc.1`                                                                                                                                              |
| Middleware allow-list   | no auth allow-list in middleware (session refresh only); matcher now also skips `icon.png`, `apple-icon.png`, `manifest.webmanifest`, `sw.js`                                                 |
| B_TO_A §1 type fixes    | `PURPOSE_RULES.assignment_resource`, `storageTarget` in `view.ts` and `world.ts` already done by A; `FilesPage.test.tsx` fixture fixed here                                                   |
| B_TO_A §3 landing path  | `landingPathFor('approved')` now `/` (+3 tests updated)                                                                                                                                       |
| UI ↔ API reconciliation | **not completable**: most routes in `UI_API_USAGE.md` are not mounted (A phases 2–4) → `docs/ROADMAP.md` P0                                                                                   |
