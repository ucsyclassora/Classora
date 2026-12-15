# Open items, assumptions and decisions this work depends on

Nothing here was decided by Member 4. Items marked **ASSUMED** are implemented behaviours that need Owner / Member 1 confirmation;
each is a one-line change in the named place.

## Owner-pending decisions (from Account-1 `OPEN_DECISIONS_REGISTER.md`)

| Decision                                                                             | What the code does today                                                                                                                                                                               | Where to change                                      |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| D-002 Drive connection model / spike S3 (`drive.file` vs a pre-existing root folder) | `drive.file` scope; the configured root folder is **verified** at connect and the connect **fails closed** if unreachable. Not tested against real Google.                                             | `drive/oauth/connection-service.ts`                  |
| D-003 download disposition                                                           | Recommendation implemented: images inline, **everything else attachment**, PDFs attachment unless `inlinePdf`; `nosniff`, `sandbox` CSP, `no-store`.                                                   | `files/domain/policy.ts`, `http/download-headers.ts` |
| D-009 backup destination                                                             | A Drive folder (`backupParentDriveId`) via `DriveGateway.copyObject`; DB export is a **port** with no adapter.                                                                                         | `archive/ports.ts`                                   |
| D-010 deletion mechanics                                                             | One Owner approval + execute, both re-authenticated, scope-hash checked, 7-day approval window. `DeletionExecutor` has **no real adapter**.                                                            | `archive/service.ts`, `domain/retention.ts`          |
| D-013 limits                                                                         | **PLACEHOLDERS**: 100 MiB / file, 2 GiB / user, allow-list = PDF, TXT/MD/CSV, PNG/JPEG/GIF/WebP, ZIP, OOXML, ODF. No audio/video. Do **not** call file handling production-ready until set and tested. | `DEFAULT_UPLOAD_POLICY`, `ALLOWED_TYPES`             |
| D-033 retention length                                                               | **2 calendar months in UTC** (recommended reading), clock starts when the later of verification/restore passed. 60 days is a config change (`months`) plus a different adder.                          | `DEFAULT_RETENTION_POLICY`                           |
| D-034 admin-only read audit                                                          | **On** (`auditAdminOnlyReads: true`).                                                                                                                                                                  | `DEFAULT_UPLOAD_POLICY`                              |
| D-026 avatar visibility                                                              | **ASSUMED** `class` (visible to approved users).                                                                                                                                                       | `PURPOSE_RULES.avatar`                               |

## ASSUMED behaviours (not in any approved document)

1. Purpose rules (`PURPOSE_RULES`): `submission` and `message_attachment` are always `private` (reachable only via `FileReferenceResolver`);
   `library` needs `files.manage_library`; `lesson_resource` needs `lessons.manage` **or** `files.manage_library`; `avatar` is year-independent.
2. An explicit file share works for `private`, `shared` and `class` files; `visibility = shared` additionally exposes the file through **folder** shares.
   (Account-1 notes proposed "moving to private revokes grants"; not adopted because the owner's explicit sharing is their intent.)
3. New files take the visibility of the folder they are uploaded into when the purpose allows it.
4. Upload session lifetime 24 h; at most 3 open uploads per user; download limit 300 / 10 min / user; restore sample size 20.
5. Folder deletion is soft and only when empty; folder operations write **no audit rows** (no catalogued action).
6. Quarantine/failed-upload events are **logged (redacted), not audited** (no catalogued action) — see `CONTRACT_PROPOSALS.md`.
7. `GranteeDirectory` (account-status lookup) does not exist yet; sharing cannot work in production until Member 2 provides it.
8. Backups run **synchronously inside the service call**. A year with many files will not fit one serverless invocation; Member 1 must run
   `startBackup` from a job runner with resumable batches (the CAS state machine already prevents concurrent runs, but a crashed run stays `backing_up` until an operator resets it — a stuck-run sweeper is **not** implemented).
9. The Files page uploads with purpose `note_attachment` from "My files" (there is no `personal` purpose) and `library` from the Library tab.
10. Sharing UI takes a person ID (no directory/search API exists).

## Not built (explicitly out of reach in this phase)

- Supabase adapters for every port; the SQL `can_read_file`; RLS and pgTAP tests (Member 1 owns schema/tests).
- R-6 archive mirrors for other modules' content.
- Job wiring for `expireStaleUploads`, `sweepRetention`, `expireStaleApprovals`.
- Antivirus/malware scanning (out of scope; quarantine is by type/content mismatch only).
- Real restore executor / database exporter / permanent-deletion executor.
