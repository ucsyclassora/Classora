# UI → API usage

All paths are under `/api/v1`, same-origin, standard envelope. Server components and server actions (identity, classroom, learning, notes pages) call module services directly and are not listed.

## New typed client (`src/shared/api-client`)

| Method | Path                                         | Request                                       | Response schema         |
| ------ | -------------------------------------------- | --------------------------------------------- | ----------------------- |
| GET    | `/me`                                        | –                                             | `MeView` (client-local) |
| GET    | `/notifications/unread-count`                | –                                             | `{count}`               |
| GET    | `/feed?cursor&limit=20`                      | –                                             | `FeedItem[]`            |
| GET    | `/feed/{kind}/{id}`                          | –                                             | `FeedItemDetail`        |
| GET    | `/announcements?cursor&limit=50`             | –                                             | `AnnouncementRecord[]`  |
| POST   | `/announcements`                             | `CreateAnnouncementRequest` + Idempotency-Key | ignored                 |
| PATCH  | `/announcements/{id}`                        | `UpdateAnnouncementRequest`                   | ignored                 |
| DELETE | `/announcements/{id}`                        | –                                             | ignored                 |
| GET    | `/academic-years`                            | –                                             | `AcademicYear[]`        |
| GET    | `/academic-years/{id}/subjects`              | –                                             | `Subject[]`             |
| GET    | `/me/notepad`                                | –                                             | `NotepadView`           |
| PUT    | `/me/notepad`                                | `SaveNotepadRequest`                          | `NotepadView`           |
| GET    | `/me/drive`                                  | –                                             | `PersonalDriveStatus`   |
| POST   | `/me/drive/connect/start`                    | –                                             | `StartConnectResponse`  |
| POST   | `/me/drive/disconnect`                       | –                                             | ignored                 |
| GET    | `/files/upload-options?purpose&subjectId`    | –                                             | `UploadOptionsResponse` |
| GET    | `/files?scope=mine\|library&cursor&limit=50` | –                                             | `FileRecord[]`          |
| GET    | `/attachments?targetType&targetId`           | –                                             | `AttachmentView[]`      |
| POST   | `/attachments`                               | `AttachRequest` + Idempotency-Key             | ignored                 |
| DELETE | `/attachments/{id}`                          | –                                             | ignored                 |

List responses may be `T[]` or `{items: T[]}`.

## Files screen and upload box (`modules/files/ui/api.ts`)

- GET `/files?scope&folderId&cursor&limit`
- GET `/folders?parentId&limit=100`, POST `/folders`
- POST `/files/uploads` (now also sends `sharing`, `subjectId`; Idempotency-Key)
- POST `/files/uploads/{id}/complete`, DELETE `/files/uploads/{id}`
- PATCH `/files/{id}` (`displayName` or `visibility`), DELETE `/files/{id}`
- GET, PUT `/files/{id}/shares`
- GET `/files/{id}/download` (links)
- Browser PUT to the returned `resumableUploadUrl` (Google, not this API)

## Existing screens

- **Class Drive:** GET `/drive/status`, POST `/drive/connect/start`, POST `/drive/disconnect`
- **Archive:** GET `/archive/runs?cursor`, GET `/archive/runs/{id}`; POST `/archive/runs/{id}/backup` (Idempotency-Key), `/verify`, `/restore-test`, `/retention/start`, `/deletion-requests`; POST `/archive/deletion-requests/{id}/approve` (`confirmation`), `/execute`
- **Chat:** GET `/conversations`, GET `/conversations/{id}/messages?limit=30&before`, POST `/conversations/{id}/messages` (`SendMessageRequest`, with `attachmentFileIds`), PATCH/DELETE `/messages/{id}`, DELETE `/messages/{id}/moderate`, POST `/conversations/{id}/read`, POST `/conversations/private`, GET `/directory`, GET `/academic-years/{id}/subjects`
- **Notifications:** GET `/notifications?limit=30&cursor`, POST `/notifications/read`, GET/PUT `/notification-preferences`
- **Calendar:** GET `/events?from&to`, POST `/events`, PATCH `/events/{id}`, POST `/events/{id}/cancel`, POST `/events/{id}/rsvp`, GET/POST `/reminders`, DELETE `/reminders/{id}`, GET `/directory`, GET `/academic-years`, GET `/academic-years/{id}/subjects`

`NotificationsScreen.tsx` still defines the old broadcast call (`POST /announcements {title, body}`), but no screen calls it any more.
