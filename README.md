<p align="center"><img src="public/brand/logo-384.png" alt="Classora" width="240" /></p>

# Classora

One-classroom learning platform for UCSY: lessons, assignments, notes, files (Google Drive), chat, schedule and a home feed of announcements.
Next.js 15 (App Router) · React 19 · TypeScript (strict) · Supabase (Postgres/Auth/RLS) · Zod · Vitest · Playwright.

> **Release status: `1.0.0-rc.1` — frontend complete, backend partly mounted.** Read
> [`docs/reports/FINAL_RELEASE_REPORT.md`](docs/reports/FINAL_RELEASE_REPORT.md) before inviting real users.
> The database schema (migrations 0001–0010), identity/classroom adapters, all UI screens, brand assets and the About page are in.
> The remaining API routes and persistence adapters are listed in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Quick start (local)

```bash
npm install            # commit the generated package-lock.json once
cp .env.example .env.local   # fill in the values from `supabase status`
npm run db:start && npm run db:reset
npm run dev
```

Full guide: [`docs/runbooks/local-setup.md`](docs/runbooks/local-setup.md). Deploying: [`docs/runbooks/deploy-vercel-supabase.md`](docs/runbooks/deploy-vercel-supabase.md).

## Scripts

`dev` · `build` · `start` · `lint` · `typecheck` · `test` · `test:e2e` · `check` (all offline gates) · `db:reset` · `db:test` · `verify:all`.

## Environment variables

| Name                                                        | Where           | Required                                             |
| ----------------------------------------------------------- | --------------- | ---------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                       | browser-safe    | yes (your public URL, no trailing slash)             |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser-safe    | yes                                                  |
| `SUPABASE_SERVICE_ROLE_KEY`                                 | **server only** | yes                                                  |
| `CRON_SECRET` (≥ 32 chars)                                  | server only     | only for the jobs endpoint                           |
| `GOOGLE_*` (5 values)                                       | server only     | optional; empty = Drive disabled                     |
| `STRICT_BUILD=1`                                            | build           | optional: make `next build` fail on type/lint errors |

Never commit `.env*` (only `.env.example`).

## Structure

`src/shared` (contracts, UI shell, i18n, brand) · `src/platform` (config, http, authz, audit, jobs) · `src/modules/<module>` (domain, service, ui) ·
`src/app` (routes) · `supabase/` (migrations + pgTAP) · `scripts/` (offline gates) · `docs/` (architecture, runbooks, reports).

## Brand

The logo lives in `public/brand/` and is generated from one source file with `python3 tools/make_brand_assets.py <logo.jpg>`.
Files are served with a one-year `immutable` cache header and pre-cached by `public/sw.js` (logo files only).

## Security model

Deny-by-default RLS, audited role changes, private files/notes/chats unreadable by admins, no service-role key outside `src/platform`, strict Zod on writes.
See [`SECURITY.md`](SECURITY.md) and [`docs/architecture/`](docs/architecture).

## License

See [`LICENSE.md`](LICENSE.md) — placeholder, the Owner has not chosen a license yet.
