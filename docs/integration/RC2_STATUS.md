# RC2 status (integration pass, 2026-12-14)

## Verified with the real toolchain

- `npm install` OK (package-lock.json included). Added missing devDependencies: jsdom, @testing-library/react, @testing-library/dom.
- `tsc --noEmit` clean. vitest 80 files / 777 tests pass. `next build` compiles (non-strict mode, dummy env).
- check:boundaries / wiring / migrations / sql / secrets pass.
- Migrations 0001-0013 apply on PostgreSQL 16; pgTAP 001-011 pass (`tools/local-db-verify.sh`; shim is local-only).

## Fixed in this pass

cookie types (supabase ssr), AppShell onClick, upload `sharing` now required (default only_me), vitest JSX automatic runtime,
missing test deps, FilesPage test gateway. New: migration 0013 notifications, notifications adapter + 4 routes
(list, unread-count, read, notification-preferences), announcement `notifyMembers` fan-out.

## NOT done

- Backend (migration + adapter + routes) still missing: communication, schedule, files, learning, notes, drive, archive. Their pages return 404 API errors.
- ESLint: 54 errors / 4 warnings remain. `next.config.ts` ignores lint/type errors unless STRICT_BUILD=1.
- Notifications adapter has no unit tests and was not exercised against live Supabase (the keyset `.or()` filter is the main risk).
- On hosted Supabase the `ops` schema must be in the API exposed schemas, or ops.* RPCs fail.
- ROADMAP.md / A_PROGRESS.md / CHANGELOG.md not updated.
