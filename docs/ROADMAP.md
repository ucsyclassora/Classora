# Roadmap — open items (honest list)

## Update 2026-12-14 (after the post-merge backend pass)

Done: identity + classroom handlers mounted (they already had adapters); new `feed` module (announcements, `/feed`, `/me/notepad`) with migrations 0011–0012 and pgTAP 009–010; `scripts/check-api-wiring.mjs`; duplicate `storageTarget` in `contracts/files.ts` removed (real `tsc` error).
Still UNVERIFIED: migrations 0011–0012 and pgTAP 009–010 were never executed; no real `tsc`/lint/vitest/`next build` yet (no network where this was written).
Still missing routes: learning, notes, files, drive, archive, communication, schedule, notifications (+ `/notifications/unread-count`), `/me/drive*`, `/files/upload-options`, `/attachments`. Feed has no schedule items yet; `notifyMembers` is accepted but sends nothing; `Idempotency-Key` on `POST /announcements` is not enforced.

## P0 — blocks real use (Account A phases 2–5 were never completed)

Only `GET /api/v1/health`, `GET /api/v1/audit-events`, `POST /api/v1/internal/jobs/run` and `GET /auth/callback` are mounted. The UI calls many more (see `docs/integration/UI_API_USAGE.md`, `ROUTE_TABLE.md`). Missing:

1. **Database (phase 2):** migrations 0011+ for files core, learning, notes + communication, schedule + notifications, archive/deletion, drive state, announcements, personal notepads, attachments, RLS completion + year-freeze, grant audit, scheduler hooks; pgTAP for each.
2. **Adapters/services (phase 3):** Supabase adapters for learning, notes, files, drive, archive, communication, schedule, notifications.
3. **Composition root + routes (phase 4):** mount every route in `docs/architecture/source/API_CONTRACTS.md` plus `GET /me`, `/feed`, `/announcements`, `/me/notepad`, `/me/drive*`, `/files/upload-options`, `/attachments`, `/files/{id}/download`; add `scripts/check-api-wiring.mjs`.
4. **Hardening (phase 5):** security tests, runbooks, rate limits on writes, CSP.
   Resume with `docs/integration/A_PROGRESS.md` ("Next chat starts here").

## P1

- Run Playwright and a live-stack smoke test (Supabase + Vercel + real Google) — see the deploy runbook; gates typecheck/lint/vitest/build/pgTAP are green and STRICT_BUILD is now the default.
- Archive: real backup destination (D-009), restore executor, permanent-deletion executor (D-010), "archive this year" UI button.
- Shared rate-limit store (D-012); personal-Drive uploads; assignment attachments; nonce-based CSP.
- Component tests for feed, notepad, upload box, attachments, About; Playwright flows for register → approve → login and attachments.
- Accessibility audit (keyboard only, 768/1280 px); replace the remaining `window.confirm` calls.
- Burmese strings need a native-reader review.

## P2

- Nonce-based CSP, scheduler choice, backups, privacy-policy review for minors, branch protection.
