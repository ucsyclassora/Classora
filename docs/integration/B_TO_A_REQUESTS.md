# B → A requests

## 1. Required for the merged tree to type-check

B copied the contract additions so the UI compiles. That exposes three places in A-owned code:

| File                                                | Fix                                                   |
| --------------------------------------------------- | ----------------------------------------------------- |
| `src/modules/files/domain/policy.ts` (~166)         | add an `assignment_resource` entry to `PURPOSE_RULES` |
| `src/modules/files/service/view.ts` (~15)           | set `storageTarget` on the `FileRecord`               |
| `src/modules/communication/testing/world.ts` (~101) | set `storageTarget` on the test double                |

## 2. Contract and database gaps

- Seed `announcements.manage` in the permission catalogue SQL; review consumers of the event union.
- `InitUploadRequest` needs `sharing` and `subjectId` (the UI sends both).
- **Route clash:** `POST /announcements` already exists as the notifications broadcast (`notifications.broadcast`, T-4 in API_CONTRACTS); the spec uses the same path for feed announcements. The UI now calls it only with the spec's shape.
- There is no `GET /announcements/{id}`; the edit form finds the record by paging the list.
- `UpdateAnnouncement` cannot clear `expiresAt`.
- `GET /files/{id}/shares` is called by the files UI but is only proposed, not in the catalogue.

## 3. Wiring

- Mount `GET /me`, `GET /notifications/unread-count` and every new route in `UI_API_USAGE.md`.
- Submissions and chat messages send `fileIds` / `attachmentFileIds`; the server must create the attachment rows for them.
- Enforce on the server that a private file cannot be attached where others can read it. The UI block is not security.
- Personal Drive OAuth callback: redirect to `/drive?personal=connected` or `/drive?personal=failed`.
- Login (`landingPathFor`, identity domain, asserted by `routes-and-cursor.test.ts`) sends approved users to `/classroom`; please change it to `/`, which is now the home feed.

## 4. Edits B made in shared or A-adjacent files — please review

- `src/shared/contracts/*`: copied additions (A's version wins).
- `src/modules/files/index.ts`: additive exports only (attachment components, their types, `UploadBox`).
