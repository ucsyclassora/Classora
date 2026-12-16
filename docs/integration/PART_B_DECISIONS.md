# PART B — decisions

1. **Server composition lives in sibling module `src/modules/files-server`.** `@/modules/files` is imported by other modules'
   client components (`communication/ui/ChatScreen.tsx`, `learning/ui/StudentViews.tsx`), so re-exporting `server.ts` from its
   index fails boundary rule IR-7 (verified: `check:boundaries` reported 3 violations with a probe re-export). `files-server`
   has no client importer; routes under `src/app/api/v1/**` import only its index (IR-1 OK). Cross-part consumers import
   `getFilesPort` / `getFilesService` / `getFilesJobHandlers` from `@/modules/files-server` instead of `@/modules/files`.
2. **TypeScript policy is the authority; SQL mirrors READ rules only.** `private.can_read_file/can_read_folder` (RLS for direct
   PostgREST reads) mirror `domain/access.ts` view/download rules but intentionally omit the consumer `reference` path, so SQL is
   never more permissive than the service. Writes and every id-addressed lookup go through `ops.files_*` (service role).
   Only the two list reads (`listFiles`, `listFolders`) use the user-scoped client (RLS narrows candidates).
3. **No client write grants** on any files table. `drive_objects` and `upload_sessions` are server-only (no policy, no grant).
4. **No generic `file_references` table**: reference semantics are consumer-owned (`FileReferenceResolver`); consumers register
   with `registerFileReferenceResolver()` (exported from `@/modules/files-server`).
5. **Drive gateway** in `files-server/server.ts` is now `await getDriveGateway()` (B2); it is the disabled gateway unless every `GOOGLE_*` is set.
6. Idempotent `ops.files_insert_*` (`on conflict (id) do nothing`) + platform Idempotency-Key at the route.
7. Archived-year freeze: triggers on `files`/`folders`; `ops.files_insert_version` checks the file's year explicitly.

## B2 (drive)

8. **`getDriveGateway()` lives in sibling module `@/modules/drive-server`, not in `@/modules/drive`.** Probe (run, then reverted): a
   `server-only` file re-exported from `drive/index.ts` gives 6 IR-7 violations (chat / learning / archive client screens reach the drive
   index through `@/modules/files` and `archive/domain`). Same reason as `files-server`. `drive`'s index stays isomorphic.
9. **One redirect URI, two flows.** Google allows the single `GOOGLE_REDIRECT_URI`; `/api/v1/drive/connect/callback` dispatches on the
   `p~` state prefix (`~` is not base64url, so no Owner state can collide). Separate cookie names and signer purposes.
10. **Tables:** `drive_connections` (history kept, at most one live row via partial unique index) and `personal_drive_connections`
    (one row/user). Constraints: `active` must hold ciphertext; `revoked` must NOT (wiped) and carry `revoked_at`. Foundation FKs only
    (`profiles`), so **no `20261214000022_cross_module_fks_2.sql` was created** — nothing in 0017 needs a cross-module FK, and
    `drive_objects -> file_versions` already exists in 0016.
11. **Status-only SQL views** (`ops.drive_connection_summary`, `ops.personal_drive_summary`) so status/upload-options never load ciphertext.
12. **Personal Drive = connection management only.** `files.initUpload` ignores the request's `sharing`/`subjectId` and files have no
    subject audience, so `/files/upload-options` offers only what upload really does: the purpose's default visibility on the Owner Drive
    (default `class` -> `class`, default `private` -> `only_me`, both `storageTarget: owner_drive`). `personal_drive` storage and `subject`
    are never offered (CR-3). Offering them would tell users their file is somewhere it is not.
13. **Audit:** the shared catalogue (`AUDIT_ACTIONS`, frozen) has no personal-drive action, so the personal flow records the catalogued
    `drive.connected` / `drive.disconnected` with `targetType: 'personal_drive_connection'` (CR-4 asks for dedicated ones).
14. **Gateway is a process singleton** (`globalThis`) so the access-token cache survives requests; a failed build is not cached.
