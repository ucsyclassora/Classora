# Deploy: GitHub + Supabase + Vercel

**What works on a real deployment today:** sign-up, email confirmation, admin approval, login, roles, classroom, academic years, subjects
(Identity + Classroom have Supabase adapters and migrations 001-009).
**What does NOT work yet:** files/Drive, chat, schedule/notifications, learning, archive, announcements. They have code and tests with in-memory fakes but
no tables, repositories or mounted API routes (`docs/integration/MISSING_IMPLEMENTATIONS.md`). Do not announce them to users.

## 1. One-time local step (cannot be done offline)
```
npm install            # creates package-lock.json (CI requires it) - commit it
npm run check          # lint, typecheck, vitest, boundaries, migrations, sql, workflows, secrets
npm run build
```
Send the first failures of `npm run typecheck`, `npm run lint` and `npm run build` back: this candidate was never compiled with the real toolchain.

## 2. GitHub
Create a private repo, `git init`, commit (never `.env.local`), push `main`. Protect `main`; CI = `.github/workflows/ci.yml`.

## 3. Supabase
1. Create a project. Auth > Providers: Email on, **Confirm email on**. Auth > URL configuration: Site URL = your Vercel URL, add `<url>/auth/callback` to redirect URLs.
2. `npx supabase login && npx supabase link --project-ref <ref> && npx supabase db push` (applies migrations 001-009). Review the migrations first; run `npm run db:reset && npm run db:test` locally before pushing.
3. Copy the project URL, anon key and service-role key.

## 4. Vercel
Import the repo. Framework: Next.js. Node 22 (`.nvmrc`). Environment variables (Production and Preview):

| Variable | Notes |
|---|---|
| NEXT_PUBLIC_APP_URL | the deployed https URL |
| NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY | from Supabase |
| SUPABASE_SERVICE_ROLE_KEY | server only; never expose |
| CRON_SECRET | >= 32 random chars; protects `/api/v1/internal/jobs/run` |
| GOOGLE_* (all or none) | see `.env.example`; leave empty to keep Drive disabled |
| GOOGLE_PERSONAL_REDIRECT_URI | `<url>/api/v1/drive/personal/connect/callback` (register as a second redirect URI in Google) |

Vercel Cron calls routes with an HTTP **GET** and, when `CRON_SECRET` is set, sends `Authorization: Bearer <CRON_SECRET>`.
The existing jobs endpoint accepts **POST** only, so either add a GET handler (same secret check) before using `vercel.json` crons,
or trigger it from an external scheduler (for example a GitHub Actions schedule) with a POST and that header. No cron is configured in this candidate.

## 5. First Owner
Follow `docs/runbooks/` owner bootstrap (migration `..005_system_state_ownership.sql`): register the Owner account first, confirm email, then claim ownership once.
