# Shared-contract proposals (Member 4)

`src/shared/contracts/**` was **not** edited. Everything below is module-local today; move to shared only if another module needs it.

| Proposal                                                                                 | Why                                                                                                           | Module-local stand-in                                      |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `UserDirectoryPort.getAccountStatus(userId)` (identity module)                           | sharing must verify "grantee is an approved account" without reading `profiles`                               | `files/ports.ts › GranteeDirectory`                        |
| `FileVersionId` branded uuid                                                             | versions need a typed id                                                                                      | `files/types.ts`                                           |
| `DriveStatusDto`                                                                         | browser-safe Drive connection status                                                                          | `drive/types.ts`                                           |
| `ArchiveRunView`, `DeletionView`                                                         | metadata-only archive views                                                                                   | `archive/types.ts`, `archive/service.ts`                   |
| `GrantView`                                                                              | share list element                                                                                            | `files/service/view.ts`                                    |
| New audit actions `file.upload.failed`, `file.quarantined`                               | quarantined/failed uploads are security-relevant but only logged (redacted) because the catalog has no action | structured log `files.upload_rejected`                     |
| Rate-limit rule `file_download` (300 / 600 s / user)                                     | downloads need a limit; only `uploadInit` exists                                                              | `files/service/files-service.ts › DOWNLOAD_RATE_RULE`      |
| File purpose `personal` (or an Owner decision that no standalone "My files" area exists) | the Files page lets users upload files that belong to no lesson/chat/note                                     | page prop `myFilesPurpose` (defaults to `note_attachment`) |
| `ErrorCode` for 416                                                                      | range errors currently map to `VALIDATION_FAILED` with a 416 status in the download route only                | —                                                          |

No existing shared name (`FileId`, `FolderId`, `FileRecord`, `InitUploadRequest/Response`, `UPLOAD_STATES`, `FILE_PURPOSES`,
`FILE_VISIBILITIES`, `ClassroomPort`, `FilesPort`, `FileReferenceResolver`, `AuditService`, `AuthorizationService`,
`ApiResponse`, `AppError`, error codes, permission keys) was redefined.
