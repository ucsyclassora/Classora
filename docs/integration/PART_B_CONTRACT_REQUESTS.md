# PART B — contract requests (nothing below was applied)

## CR-1 server entry for modules whose index is client-imported

- **What/why:** `@/modules/files` (and `@/modules/drive`; B2 used the sibling `drive-server`) are imported by client components of other modules, so their indexes
  cannot re-export server composition (IR-7). Part B worked around it with sibling modules (`files-server`).
- **Proposed (merge owner, optional cleanup):** in `scripts/lib/boundaries.mjs` allow `src/modules/<n>/server.ts` as a
  cross-module import target for server-only files (`/^src\/modules\/[^/]+\/(index|server)\.tsx?$/`), then fold `files-server`
  back into `files/server.ts`. Not required for the merge.

## CR-2 missing endpoints the shared api-client calls (not in any proposal handler)

- `GET /api/v1/files/upload-options?purpose=&subjectId=` (UploadBox) — **implemented in B2** (see decision 12 for what it offers).
- `GET /api/v1/me/drive`, `POST /api/v1/me/drive/connect/start`, `POST /api/v1/me/drive/disconnect` (api-client paths) —
  **implemented in B2**; the Owner endpoints stay at `/drive/*`.

## CR-3 `files.initUpload` must honour `sharing` / `subjectId` (blocks personal-Drive uploads and subject audiences)

- **What/why:** `InitUploadRequest.sharing` and `subjectId` are validated but ignored by `files-service.initUpload` (visibility = purpose default,
  Drive = the single injected gateway). `files/domain/access.ts` has no subject audience either.
- **Proposed (B1 owner / merge):** map `sharing` -> visibility (`only_me` private, `class` class, `subject` + enrolment check), persist
  `storage_target`, and pick the gateway by target (a per-user gateway built from `personal_drive_connections` via the same
  `createTokenProvider`/`createGoogleDriveGateway`). Then flip `resolveUploadOptions` (`drive-server/upload-options.ts`) to the
  contract table (`only_me`->`personal_drive`, `class|subject`->`owner_drive`, reasons `DRIVE_NOT_CONNECTED` / `OWNER_DRIVE_UNAVAILABLE`).

## CR-4 dedicated audit actions for the personal Drive

- Add `drive.personal_connected` / `drive.personal_disconnected` to `AUDIT_ACTIONS` (`src/shared/contracts/audit.ts`, frozen) and change the two `action:` strings in `drive/oauth/personal-service.ts`.
