# Integration notes for Member 1 (composition root)

The modules are **ports-and-adapters libraries**. They read no environment and import no server-only code. The app layer supplies
everything. Nothing in this file has been run against a real database or Google account.

## 1. Navigation items to merge (global navigation is Member 1's)

| href       | label key       | who sees it (UX only; the API enforces) |
| ---------- | --------------- | --------------------------------------- |
| `/files`   | `files.title`   | every approved member                   |
| `/drive`   | `drive.title`   | Owner (`drive.manage_connection`)       |
| `/archive` | `archive.title` | Senior Admin / Owner (`archive.view`)   |

Exports: `FILES_NAV_ITEMS`, `DRIVE_NAV_ITEMS`, `ARCHIVE_NAV_ITEMS`. My three pages (`src/app/{files,drive,archive}/page.tsx`) wrap their content
in `AppShell` through `FilesScreen` / `DriveScreen` / `ArchiveScreen`. When a group layout renders `AppShell`, change the pages to render
`<FilesPage />`, `<DrivePanel />`, `<ArchivePage />` directly.

## 2. Route files to create (all thin; export names are the Next.js method names)

| File under `src/app/api/v1/`                                                                                            | Exports                                                                |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `files/uploads/route.ts`                                                                                                | `POST = routes.initUpload`                                             |
| `files/uploads/[uploadId]/route.ts`                                                                                     | `DELETE = routes.cancelUpload`                                         |
| `files/uploads/[uploadId]/complete/route.ts`                                                                            | `POST = routes.completeUpload`                                         |
| `files/route.ts`                                                                                                        | `GET = routes.listFiles`                                               |
| `files/[id]/route.ts`                                                                                                   | `GET = getFile`, `PATCH = patchFile`, `DELETE = deleteFile`            |
| `files/[id]/download/route.ts`                                                                                          | `GET = routes.download`                                                |
| `files/[id]/versions/route.ts`                                                                                          | `POST = routes.initVersion`                                            |
| `files/[id]/shares/route.ts`                                                                                            | `PUT = putFileShares`, _(proposed)_ `GET = getFileShares`              |
| `folders/route.ts`                                                                                                      | `GET = listFolders`, `POST = createFolder`                             |
| `folders/[id]/route.ts`                                                                                                 | `PATCH = patchFolder`, `DELETE = deleteFolder`                         |
| `folders/[id]/shares/route.ts`                                                                                          | `PUT = putFolderShares`, _(proposed)_ `GET = getFolderShares`          |
| `drive/connect/start/route.ts`, `…/callback/route.ts`, `drive/disconnect/route.ts`, `drive/status/route.ts`             | `driveRoutes.connectStart / connectCallback / disconnect / status`     |
| `archive/runs/route.ts`, `archive/runs/[id]/route.ts`                                                                   | `listRuns`, `getRun`                                                   |
| `archive/runs/[id]/{backup,verify,restore-test}/route.ts`, `…/retention/start/route.ts`, `…/deletion-requests/route.ts` | `backup`, `verify`, `restoreTest`, `startRetention`, `requestDeletion` |
| `archive/deletion-requests/[id]/{approve,execute}/route.ts`                                                             | `approveDeletion`, `executeDeletion`                                   |

Every handler has the signature `(request: Request, context: { params }) => Promise<Response>` (Next 15 `params` promise supported).
Static `files/uploads` wins over dynamic `files/[id]` in the App Router.

## 3. Composition sketch (UNTESTED — shows the dependency graph, not a verified file)

```ts
// e.g. src/app/_composition/member4.ts  (server only)
const authz = await getAuthorizationService();                       // @/platform/authz/server
const classroom: ClassroomPort = /* Member 1/2 adapter */;
const vault = await createSecretBox(env.GOOGLE_TOKEN_ENCRYPTION_KEY);
const tokens = createTokenProvider({ store: driveConnectionStore, vault, oauth, audit });
const drive = configured
  ? createGoogleDriveGateway({ fetch, tokens, config: { rootFolderId: env.GOOGLE_DRIVE_ROOT_FOLDER_ID, appOrigin: env.NEXT_PUBLIC_APP_URL } })
  : createDisabledDriveGateway();
const files = createFilesService({ repos /* Supabase adapters */, drive, vault, classroom, authz, audit, directory, references, rateLimiter });
const routes = createFilesRoutes({
  authenticate: (req) => authz.getContext(req),
  files, folders: createFolderService({ …, access: files.access }),
  idempotency: { parseKey: parseIdempotencyKey, run: runIdempotent, store: supabaseIdempotencyStore },
});
```

- `references`: each module registers its `FileReferenceResolver` (lesson resources, submissions, message attachments) — the files module never imports them.
- `authz` here is the platform `AuthorizationService`; `assertYearWritable` is the single source of `ARCHIVE_READ_ONLY`.
- Idempotency helpers are **injected** because `@/platform/idempotency` imports `node:crypto`.
- `lastAuthenticatedAt(request)` for archive approve/execute: decode the session JWT with the platform helper.
- Pass a **no-op `AuditService`** for events the catalog marks OPS (`drive.*`, `archive.*`) once the `ops.*` SQL functions record them.

## 4. Jobs to schedule (none are wired)

| Job                             | Function                                                               | Cadence      |
| ------------------------------- | ---------------------------------------------------------------------- | ------------ |
| Close abandoned uploads         | `files.expireStaleUploads(limit)`                                      | every 15 min |
| Mark elapsed retention          | `archive.sweepRetention(limit)`                                        | daily        |
| Expire stale deletion approvals | `archive.expireStaleApprovals(limit)`                                  | hourly       |
| Backup / verify / restore steps | `archive.startBackup` … run from a job runner, **not** an HTTP request | on demand    |

## 5. Other modules' obligations

- Call `FilesPort.assertAttachable(ctx, fileId, purpose)` **before** attaching a file (lesson resources, submissions, message attachments, note attachments).
- Register a `FileReferenceResolver` that itself enforces archive/privacy rules for its content.
- Identity module: provide an account-status lookup for sharing (`GranteeDirectory`).
- Client code of other modules importing from `@/modules/files` passes the repository's static boundary check (probed with a temporary file),
  but **has not been verified in a real client bundle** — the index also re-exports the route factory, which imports `@/platform/http`.
  If that ever drags server code into a client chunk, split the UI exports out (needs a second public entry, i.e. a boundary-rule change by Member 1).

## 6. Environment (placeholders only; nothing added by me)

`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (≥ 32 chars, HKDF-derived — key rotation uses `keyId`), `GOOGLE_DRIVE_ROOT_FOLDER_ID`,
plus the proposed backup-folder variable (see `FOUNDATION_CHANGE_REQUEST.md` §5). The OAuth redirect URI must equal
`<app origin>/api/v1/drive/connect/callback`.
