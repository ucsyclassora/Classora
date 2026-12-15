# Changelog

## 1.0.0

- Added backends for chat (conversations, messages, read state, realtime signals), schedule (events, RSVP, reminders), files (resumable uploads, shares, downloads), Google Drive (Owner + personal OAuth, encrypted tokens), learning (lessons, assignments, submissions, grades), notes and year archive (freeze, retention, deletion approvals).
- Migrations 0011–0023; pgTAP 001–021; cross-module foreign keys (0021, 0022); server-side classroom facts for jobs (`ops.classroom_*`); server-side notification preferences (0023).
- Cross-module wiring in `src/composition/*` (event bus, job registry, file-reference resolvers) started from `src/instrumentation.ts`.
- `/api/v1/internal/jobs/run` accepts GET (Vercel Cron) and POST (GitHub Actions workflow `jobs-cron.yml`).
- Strict builds by default (`STRICT_BUILD=0` disables); 0 lint errors; browser bundle no longer carries server env names (`platform/config/public-env.ts`).
- Known limits: see `docs/runbooks/deploy-vercel-supabase.md` section 6.

## 1.0.0-rc.1 (final merge)

- Merged Account A (contracts, permission `announcements.manage`, migration 0010) and Account B (brand, authenticated shell, home feed, notepad, personal Drive UI, attachments, About, EN/MY) onto candidate v0.1.1. Contract conflicts: A's version wins.
- New logo (enhanced/sharpened, regenerated icons, favicon, OG image, 384/768 hero sizes); logo on the login and all auth pages; redesigned auth card.
- About page: developer contact shown as Telegram and Gmail boxes (no addresses displayed).
- Logo caching: one-year `immutable` headers on `/brand/*` and a logo-only service worker (`public/sw.js`).
- Vercel: build no longer blocked by unverified type/lint errors unless `STRICT_BUILD=1`; middleware tolerates missing env instead of failing every page.
- Approved users now land on `/` (home feed) after login.
- Not done: backend phases 2–5 (see `docs/ROADMAP.md`).

Earlier history: `docs/history/INTEGRATION_STATUS_v0.1.1.md`, v0.1.1 and v0.1.0 notes in git history of the foundation.
