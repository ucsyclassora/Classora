# PART B — merge notes (B1 files merged; B2 drive finished — verified locally, NOT against live Google/Supabase)

## (a) Files touched outside the drive/files modules (B2 session)

- Append-only: `scripts/lib/sql-lint.mjs` (`SERVER_ONLY_TABLES` += `drive_connections`, `personal_drive_connections`);
  `supabase/tests/database/001_foundation_structure.sql` (allow-list, test 3, same two names).
- Generated: `docs/integration/ROUTE_TABLE.md` (regenerate with `node scripts/check-api-wiring.mjs --write`; resolve conflicts by regeneration).
- New route files (8, one line each): `src/app/api/v1/drive/{connect/start,connect/callback,status,disconnect}/route.ts`,
  `src/app/api/v1/me/drive/route.ts`, `…/me/drive/connect/start/route.ts`, `…/me/drive/disconnect/route.ts`, `src/app/api/v1/files/upload-options/route.ts`.
- One owner-authorised line in `src/modules/files-server/server.ts` (gateway). `job-handlers.ts`, `package.json`, `vercel.json`, CHANGELOG, ROADMAP, deploy runbook, FINAL_PROGRESS: **not touched**. `.env.example`: not touched (all `GOOGLE_*` already present).
- Own modules: `src/modules/drive/**` (additive: personal service, `http/personal-handlers.ts`, `PersonalDriveStore` types, in-memory personal store, index exports), new `src/modules/drive-server/**`.

## (b) Cross-module FKs wanted

- **B2 needs none.** `drive_connections.connected_by` / `personal_drive_connections.user_id` point at foundation `profiles` (inside 0017). `drive_objects -> file_versions` is already in 0016. Therefore `20261214000022_cross_module_fks_2.sql` was **not created** (nothing genuinely new).
- Unchanged from B1 (merge owner, `…021`): `message_attachments.file_id -> files(id)`; learning/notes/archive `*.file_id -> files(id)` (all `on delete restrict`) — already in 0021 per the baseline.

## (c) Job handlers

- None for drive (`job-handlers.ts` not touched). B1's `getFilesJobHandlers()` (`files.expire_stale_uploads`) is unchanged.

## (d) Notification sources/handlers: none.

## (e) Env / runbook

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_DRIVE_ROOT_FOLDER_ID`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (all five or none; already in `.env.example`).
- **Callback path:** `${NEXT_PUBLIC_APP_URL}/api/v1/drive/connect/callback` (= `GOOGLE_REDIRECT_URI`). Full steps: `PART_B_RUNBOOK_SNIPPET.md`.

## Exports / wiring for the merge owner

- `import { getDriveGateway } from '@/modules/drive-server'` (NOT `@/modules/drive`, see PART_B_DECISIONS 8). `files-server/server.ts` already uses it.
- Other consumers of the gateway (archive backup) should call the same function; it is a process singleton.

## (f) Open items

1. **CR-3** `files.initUpload` ignores `sharing`/`subjectId`: personal-Drive storage and subject audiences are not offered by `/files/upload-options` and personal Drives are status-only. Needs a B1-side change.
2. **Spike S3** (Owner root folder under `drive.file`) and every real-Google behaviour (CORS on session URIs, 308 handling, md5 availability, Testing-mode 7-day refresh-token expiry) are unverified — staging test required.
3. Personal status shows `googleEmail: null` (the OAuth client stores Google's _display name_; the contract wants an e-mail). Adding `emailAddress` to the `about` call needs a live check first.
4. **CR-4** dedicated audit actions for the personal Drive (uses `drive.connected` / `drive.disconnected` meanwhile).
5. `ops-files.ts` rpc-arg mapping (B1) is still not unit-tested; `getFilesRoutes`/`getDriveRoutes` composition (`server.ts` files) is covered only by tsc/build/wiring, not by an integration run.
6. Upload-options and personal routes have no rate limit (cheap reads / OAuth start); OAuth start could be limited if abuse appears.

## (g) Commands run (final tree, this session)

- `tools/local-db-verify.sh` (Postgres 16.x + pgTAP 1.3.2): migrations 0001–0018 + 0021 apply (incl. `0017_drive`); pgTAP 001–014, **015_drive (61 assertions)**, 016, 020 all `ok`.
- `npx tsc --noEmit` 0 errors · `npx eslint .` 0 errors / 2 known warnings (ChatScreen) · `npx vitest run` **87 files / 865 tests** pass (baseline 83 / 819: +4 files, +46 tests).
- `npm run check:boundaries|wiring|migrations|sql|secrets` pass (79 route files / 106 handlers; 19 migrations).
- `NEXT_TELEMETRY_DISABLED=1 STRICT_BUILD=1 npx next build` (env from `.env.example`) compiled successfully · `node scripts/check-client-bundle.mjs` OK (155 files).
- IR-7 probe (re-export a `server-only` file from `drive/index.ts`): 6 violations, then reverted; `check:boundaries` OK again.
- **NOT run:** live Supabase, real Google OAuth/Drive, Playwright, the upload -> complete -> download -> share -> delete smoke (runbook §5), anything needing another part's runtime.
