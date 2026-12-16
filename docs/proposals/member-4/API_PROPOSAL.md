# API proposal (Member 4)

No endpoint outside the Account-1 catalog is **required**. Details the catalog leaves open, which the handlers fixed
(please confirm or amend), and two optional additions.

## Fields the catalog did not define (implemented as strict Zod schemas in `files/schemas.ts`)

| Endpoint                                                 | Request                                                                                         | Response                                                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| F-1 `POST /files/uploads`                                | shared `InitUploadRequest`                                                                      | **201** shared `InitUploadResponse`; replay with the same `Idempotency-Key` + body re-derives the same session                                 |
| F-2 `POST /files/uploads/{uploadId}/complete`            | none                                                                                            | **200** `FileRecord`; `422 UPLOAD_NOT_VERIFIED` while bytes are missing/unverifiable (retryable); `415` on content/type mismatch (quarantined) |
| F-3 `DELETE /files/uploads/{uploadId}`                   | none                                                                                            | **204** (idempotent)                                                                                                                           |
| F-4 `GET /files`                                         | `limit, cursor, scope=mine\|library\|shared (default mine), folderId, academicYearId, purpose`  | `FileRecord[]`, `meta.nextCursor`                                                                                                              |
| F-5 `GET /files/{id}/download`                           | optional single `Range`                                                                         | 200/206 stream; 416 when unsatisfiable; headers in `http/download-headers.ts`                                                                  |
| F-6 `PATCH /files/{id}`                                  | `{displayName?, folderId?\|null, visibility?}` (≥1 field, strict)                               | `FileRecord`                                                                                                                                   |
| F-7 `POST /files/{id}/versions`                          | `{mimeType, sizeBytes}` strict                                                                  | 201 `InitUploadResponse`                                                                                                                       |
| F-8 `PUT /files/{id}/shares`, `PUT /folders/{id}/shares` | `{grants:[{granteeUserId, access:'read'\|'write', expiresAt?}]}` = the **complete** desired set | resulting grant list                                                                                                                           |
| F-9 `GET /folders`                                       | `limit, parentId, academicYearId`                                                               | `Folder[]`                                                                                                                                     |
| F-9 `POST /folders`                                      | `{name, parentId?, academicYearId?, visibility?, inheritPermissions?}`                          | 201 `Folder`                                                                                                                                   |
| F-9 `PATCH /folders/{id}`                                | `{name?, parentId?, visibility?, inheritPermissions?}`                                          | `Folder`                                                                                                                                       |
| R-1 `GET /archive/runs`                                  | `limit, cursor`                                                                                 | `ArchiveRunView[]` (metadata only)                                                                                                             |
| R-2/R-3                                                  | no body                                                                                         | `ArchiveRunView`; backup returns **202**                                                                                                       |
| R-4 `…/deletion-requests`                                | none                                                                                            | 201 `{id, archiveRunId, state, requestedAt, approvalValidUntil, confirmationPhrase}`                                                           |
| R-5 `…/approve`                                          | `{confirmation}` strict                                                                         | same shape, `state:'approved'`                                                                                                                 |
| R-5 `…/execute`                                          | none                                                                                            | same shape, `state:'executed'`                                                                                                                 |

## Optional additions (NOT in the catalog — implemented in the module, **not to be wired until approved**)

- `GET /files/{id}/shares` and `GET /folders/{id}/shares` — owner-only list of active grants. Without them the share editor
  cannot show existing grants, and `PUT` (replace semantics) could silently drop grants the owner never saw.
  Handlers: `getFileShares`, `getFolderShares`. The UI calls the file one.

## Catalog notes

- `GET /archive/runs/{id}` additionally returns `yearLabel` so the UI can show the exact phrase to type.
- No endpoint exposes Drive ids, session URIs (except F-1's `resumableUploadUrl` to the uploader), manifests or locations.
- A share-target picker needs a directory/search endpoint from Member 2; until then the UI takes a person ID.
