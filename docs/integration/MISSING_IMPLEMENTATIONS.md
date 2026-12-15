# MISSING_IMPLEMENTATIONS (nothing below is hidden or stubbed as "done")

Legend: **Implemented** = real code, tested with fakes. **Fake** = in-memory adapter for tests only. **Missing** = does not exist.

## Persistence (Supabase repositories)
- Member 2: identity + classroom Supabase adapters exist (`modules/identity/adapters`, `modules/classroom/adapters`), tested against fakes only.
- Members 3, 4, 5: **no Supabase repositories** (lessons, assignments, submissions, grading, notes, files, folders, drive connections, upload sessions, archive/backup, chat, events, reminders, notifications). Only in-memory repositories.
- No migrations for any of these tables (proposals only: `DATABASE_INTEGRATION_PROPOSAL.md`).
- Required for Drive: `drive_connections` with `kind/owner_user_id`, `files.storage_*`, partial unique indexes.

## API routes and wiring
- No member route handlers are mounted under `src/app/api/v1`. Handlers exist (files, drive, schedule, notifications, chat) but nothing connects them to Next.js.
- `/api/v1/drive/personal/{connect/start, connect/callback, disconnect, status}` -> handlers support `variant:'personal'`; **route files missing**.
- No composition root: nothing builds the router with `gatewayFor` (Google gateway + token provider bound to the connection id + the record's root folder).
- `GET /api/v1/announcements` (read model) **missing**.

## Production adapters
- Google Drive gateway, OAuth client, resumable upload: implemented in Member 4's code but **never run against Google** (untested API behaviour, including the `drive.file` scope with a personal root folder `root`).
- Fake: `createFakeDrive`, `createFakeStorage`, in-memory stores. Test/dev only.
- `FileReferenceResolver`/`FilesPort` implementations for Members 3 and 5 against real data: Missing.

## Personal Drive
- UI to connect/disconnect a Personal Drive (only the Owner `DrivePanel` exists): **Missing**.
- Handling of "Google account changed" beyond label equality; orphan reconciliation of personal objects; user-facing "reconnect to recover files" flow: Missing.
- Subject-level audience (`subject_id`, enrollment-based visibility) for shared files: Missing. Current "Share with Subject" = purpose/folder visibility rules.
- A dedicated study-file purpose (today only `note_attachment`): Missing, contract decision.

## Home Page
- Schedule tags: implemented (client fetch of events), not rendered/tested in a DOM.
- Announcement tags: component implemented; **backend read model, announcement table, audience selection and attachments are missing**. "Only authorized admins can create" relies on Member 5's create route (permission-checked, fan-out only).
- Announcement attachment authorization through the shared file resolver: Missing.
- `app/page.tsx` relies on `loadViewer` (Member 5 chat helper) for the viewer; a proper app shell/navigation is a pending Foundation request.

## Background jobs, Realtime, backup/restore
- Reminder dispatch, upload expiry (`expireStaleUploads`), retention clock, backup/verify/restore-test workers: logic exists, **no job registration/scheduler wiring**.
- Supabase Realtime wiring for chat/notifications: **Missing** (poll fallback only). `message.updated` signal not defined.
- Backup/restore: never executed. Backups exclude personal-drive files by design (confirm).

## Security checks still to do
RLS policies and pgTAP tests for all new tables; SQL-level private-file listing filter; threat review of the personal OAuth redirect URI (needs a second redirect URI registered in Google); rate limits on personal connect; penetration of token refresh paths; real CSRF/cookie behaviour of the second state cookie in a browser; ESLint security rules.

## Tooling
Real lint/typecheck/vitest/build/e2e/pgTAP: NOT RUN. DOM test environment and `@testing-library/react` declaration: Missing.
