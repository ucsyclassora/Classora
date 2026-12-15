# Deploy: GitHub → Vercel + Supabase (Owner-run; no AI deploys)

Version 1.0.0. Everything below was written from code and local verification (PostgreSQL 16 + pgTAP, unit tests, production build).
**It has NOT been run against a live Supabase project, a live Vercel project or real Google.** Expect to fix 1–3 small things on the first
deploy; send the exact error text (and the file it names) to Claude.

## 0. Before the first push (your computer)

1. `npm install` (needs network) and commit the updated `package-lock.json`.
2. `npm run format` once (Prettier) and commit — CI runs `format:check`.
3. `npm run typecheck && npm run lint && npm test && npm run build` — all must pass. (`next build` is strict by default; `STRICT_BUILD=0` is an emergency switch only.)
4. Create a GitHub repository and push. Never commit `.env.local`. Follow `GITHUB_UPLOAD_STEPS.md`.

## 1. Supabase (new project)

1. Create the project. Copy **Project URL**, **anon key**, **service_role key** (Settings → API).
2. `supabase link --project-ref <ref>` then `supabase db push` (applies migrations 0001–0023 in order; needs the Supabase CLI, not Docker).
3. **Settings → API → Exposed schemas: add `ops`** (the server calls `ops.*` functions through it). Without this most writes fail.
4. Auth → URL configuration: Site URL = your Vercel URL; add `<your-url>/auth/callback` to Redirect URLs. Email confirmations stay ON.
5. Create the single Owner account: `docs/runbooks/owner-bootstrap.md` (register in the app, confirm the e-mail, then run `select ops.bootstrap_owner('<uuid>')` in the SQL editor).

## 2. Vercel

1. Import the GitHub repository. Framework: **Next.js** (auto). Node **22.x**. Build/output: defaults.
2. Environment variables (Production **and** Preview):

| Variable                                                     | Value                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                        | your Vercel URL, no trailing slash                                    |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from Supabase (baked in at build time: change → **Redeploy**)         |
| `SUPABASE_SERVICE_ROLE_KEY`                                  | from Supabase — mark **Sensitive**, never expose                      |
| `CRON_SECRET`                                                | random string, ≥ 32 chars (`openssl rand -base64 48`)                 |
| `LOG_LEVEL`                                                  | `info`                                                                |
| `GOOGLE_*` (5 variables)                                     | only for Drive — see section 4. Leave **all** empty to keep Drive off |

3. Deploy. `/api/v1/health` must return `{"status":"ok"}`; then open `/auth/login`.

## 3. Background jobs (reminders, due-soon notices, stale-upload expiry, archive label sweeps)

The runner is `/api/v1/internal/jobs/run`, protected by `Authorization: Bearer $CRON_SECRET`. Without a scheduler nothing time-based happens.
Choose ONE:

- **GitHub Actions (works on any Vercel plan)** — `.github/workflows/jobs-cron.yml` runs every 5 minutes. Add repository secrets `APP_URL` (your Vercel URL) and `CRON_SECRET` (same value as Vercel). Check Actions → _jobs-cron_ → _Run workflow_ once.
- **Vercel Cron (Pro plan only; Hobby allows daily jobs)** — add `vercel.json`: `{ "crons": [{ "path": "/api/v1/internal/jobs/run", "schedule": "*/5 * * * *" }] }`. Vercel sends the secret as a Bearer header on a GET; the route accepts GET and POST.
  No job ever deletes archived data (INV-11).

## 4. Google Drive (only if you want file uploads)

Drive is **off by default**: with every `GOOGLE_*` empty, uploads are refused and `/drive` says "not configured". Setting only some of them fails env validation (all-or-nothing).

1. Google Cloud Console: create/select a project, **enable the Google Drive API**.
2. OAuth consent screen: app name + support e-mail; scope **only** `https://www.googleapis.com/auth/drive.file`. Publish the app (refresh tokens of apps left in _Testing_ expire after 7 days — verify in the console).
3. Credentials → OAuth client ID → _Web application_. Authorised redirect URI = `${NEXT_PUBLIC_APP_URL}/api/v1/drive/connect/callback` (exact, no trailing slash).
4. Create the Drive folder that will hold all files; copy its id.
5. Vercel env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (= the URI above), `GOOGLE_DRIVE_ROOT_FOLDER_ID`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (≥ 32 random chars; rotating it forces a reconnect). Redeploy.
6. As the Owner (permission `drive.manage_connection`, re-login within 10 minutes) open **/drive** and connect. Disconnect revokes the token and wipes the stored ciphertext.

## 5. Smoke test (staging first; none of these have been run on a live stack)

1. Register a second account → Owner approves it → it logs in. 2. Owner creates a school year, activates it, adds the member and a subject.
2. Announcement → notification appears. 4. Chat: class conversation + a private message. 5. Calendar: create an event with a reminder; the reminder fires after the cron runs.
3. Learning: lesson → assignment → student submission → grade released (notification). 7. Notes: create a private note. 8. Files (Drive connected): upload → download as another member → delete (object lands in Drive **trash**).
4. Archive (Owner, fresh login): `POST /api/v1/academic-years/{id}/archive` freezes the year (see limits below).

## 6. Known limits in 1.0.0 (read before announcing to users)

- **Year archive stops at "frozen".** The backup, restore-test and permanent-deletion executors are fail-closed stand-ins (`archive-server/server.ts`, `MERGE(Part A)` markers): backup answers 503 `drive.not_connected` until a real backup destination (decision D-009) exists. Nothing is ever deleted. There is no UI button to archive a year (API only).
- Personal Drive: the connection works; uploading into a _personal_ Drive is not routed yet.
- Rate limiter is in-memory **per server instance**: limits are not shared across Vercel instances (decision D-012 open).
- Notifications: in-app only (no e-mail/push). Preferences of the recipient are honoured server-side (migration 0023).
- Assignment attachments have no storage (`assignment_resource`); Burmese strings need a native-reader review; Playwright E2E specs exist but were not run.
- Nonce-based CSP is not enabled (static security headers are).
