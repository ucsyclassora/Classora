# A_TO_B_NOTES — what Account B (or the Final Merger) must change in B-owned paths

Account A never edits `ui/**`, `src/app/**` pages, `src/shared/ui|i18n|app-info|api-client/**`, `public/**`, `tests/e2e|ui/**`.

## 1. Compile breaks caused by Phase-1 contract changes (found with the stub-based `tsc`; **UNVERIFIED with the real compiler**)

| File                                      | Problem                                                       | Fix                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/modules/files/ui/FilesPage.test.tsx` | `FileRecord` fixture lacks the now-required `storageTarget`   | add `storageTarget: 'owner_drive'`                                                                                                                                                                                                                                                                                                                         |
| `src/modules/files/ui/useUploads.ts`      | builds `InitUploadRequest` without the now-required `sharing` | send `sharing` from the Public/Private selector (spec §5 R5): Private ⇒ `only_me`; Public ⇒ `subject` (+ `subjectId`) or `class`. Use `GET /files/upload-options` to enable/disable options; never send a Drive id. For fixed-sharing purposes (`submission`, `message_attachment`) send `subject` / `class` as the matrix says without showing a selector |

## 2. Contract facts B must code against

- Exact schemas: `src/shared/contracts/{feed,notepad,personal-drive,attachments,files}.ts`. A's version wins over any copy in B's tree.
- `FileRecord.storageTarget` is informational: show a lock/"Private" badge only when `visibility === 'private'`; never display Drive ids.
- New error codes the UI must map to messages (keys listed in `A_I18N_KEYS_NEEDED.md` once written): `DRIVE_NOT_CONNECTED`, `OWNER_DRIVE_UNAVAILABLE`, `ATTACHMENT_NOT_ALLOWED`, `NOTEPAD_VERSION_CONFLICT`, `NOTEPAD_TOO_LARGE`.
- `announcements.manage` appears in `auth.permissions`; it is UI convenience only, the server enforces it.
- Feed tags are data: render with a dynamic loop and a `neutral` tone fallback for unknown keys.

## 3. Status of the routes B calls

At the end of this run **none of the §10 routes are mounted yet** (Phases 2–4 not done). B should keep coding against the spec; `ROUTE_TABLE.md` will list what is mounted.
