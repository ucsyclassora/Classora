# `files` module (Member 4)

Server-authoritative file metadata, upload/download authorization, folders and sharing. **Bytes live in Google
Drive; this module never serves a Drive id, URL or token to a browser** (except the short-lived resumable upload
URL, only to the authenticated uploader).

## What is implemented (all covered by unit tests with fakes)

| Area                                                                                                                             | Where                                            |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Upload init / complete / cancel / resume, server-side verification (size, magic-byte sniff, quota, year writable), versions      | `service/files-service.ts`                       |
| One access decision for every read/write (private files, folder-share inheritance D-019, archive INV-10, admin-only, references) | `domain/access.ts`                               |
| Folders: create/rename/move/delete, cycle + depth guard, unique sibling names, sharing                                           | `service/folder-service.ts`, `domain/folders.ts` |
| Sharing (replace-set, approved + eligible grantees, expiry, audit)                                                               | `service/grants.ts`                              |
| Shared `FilesPort` implementation (`assertAttachable`, `canRead`, `describe`)                                                    | `service/files-port.ts`                          |
| HTTP route adapters for catalog F-1…F-9 (+ 2 PROPOSED `GET …/shares`)                                                            | `http/routes.ts`, `http/download-headers.ts`     |
| Upload policy, name normalization (NFC, Burmese-safe), MIME allow-list, byte sniffing                                            | `domain/policy.ts`, `domain/sniff.ts`            |
| UI: files page (tabs, folders, upload queue with progress/cancel/retry, rename, share, delete), resumable chunked uploader       | `ui/`                                            |
| In-memory repositories + test kit (tests/dev only)                                                                               | `testing/`                                       |

## What is NOT implemented (blocked — see `docs/proposals/member-4/OPEN_ITEMS.md`)

- **No Supabase adapter**: the tables (`files`, `file_versions`, `drive_objects`, `upload_sessions`, `folders`,
  `file_permissions`) are not in migrations 001–008. Persistence exists only as `testing/memory.ts`.
- **No route files** under `src/app/api/v1/**` (outside my declared folders): the handlers are ready; Member 1 wires them
  (`INTEGRATION_NOTES.md`).
- No live Google Drive call has ever been made. The gateway is tested against a faked `fetch` only.

## Rules the code enforces

- A denied or unknown file is always `404 NOT_FOUND` (never `403`), so existence is not leaked.
- Only `complete` versions are served; `pending/failed/quarantined` are visible to the owner as metadata only.
- Private files are never reachable through folder shares; no admin/Owner blanket read (INV-09).
- Archived/planned years: writes → `ARCHIVE_READ_ONLY`; reads need historical membership **and** an approved account.
- Drive objects are only ever moved to Drive **trash** (recoverable); permanent deletion exists only in the archive workflow.

## Public API (`index.ts`)

Isomorphic, no `process.env`, no `server-only` import. Secrets/config are injected by the composition root.
