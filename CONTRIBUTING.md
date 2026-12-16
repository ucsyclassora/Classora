# Contributing

1. Branch from `main`; keep changes inside one module where possible (`npm run check:boundaries`).
2. Before pushing: `npm run check` (lint, types, unit tests, boundary/migration/SQL/workflow/secret checks). Database changes: `npm run db:reset && npm run db:test` on a **local** Supabase only.
3. Every user-facing string goes into both `src/shared/i18n/messages/en.json` and `my.json`.
4. Never commit `.env*`, keys or production data.
