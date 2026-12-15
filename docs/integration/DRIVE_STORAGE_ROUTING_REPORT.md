# DRIVE_STORAGE_ROUTING_REPORT

Status: **implemented in code and unit-tested with fake Drives; NOT verified against Google.** Candidate only.

## 1. Policy as implemented

| Upload privacy (UI label) | storage_type | Drive holding the bytes | Default access visibility |
|---|---|---|---|
| `shared` ("Share with Subject") | `owner_drive` | Owner's connected Google Drive | purpose rule default (`class`/`shared`; `private` only for audience-bound purposes) |
| `private` ("Only me") | `personal_drive` | the **uploading member's** connected Google Drive | `private` |

The destination comes **only** from (a) the authenticated user (`ctx.userId`) and (b) the explicit `privacy` value.
It is never read from the request and never inferred from the parent folder/Subject.

Code: `src/modules/drive/routing/storage-router.ts` (router), `src/modules/files/domain/storage-policy.ts` (rules),
`src/modules/files/service/files-service.ts` (every Drive call goes through `deps.router`; the old single `deps.drive` is gone).

## 2. Flows

**Owner Drive (shared).** `POST /files/uploads {privacy:"shared"}` -> `router.routeUpload(ctx,"shared")` -> active `owner` connection
(else `SERVICE_UNAVAILABLE drive.owner_unavailable`, upload stops) -> resumable session on that connection's gateway ->
file row stores `storage = {owner_drive, <Owner user id>, <connection id>}`.

**Personal Drive (private).** `{privacy:"private"}` -> `routeUpload(ctx,"private")` -> active `personal` connection **of `ctx.userId`**
(else `PRECONDITION_FAILED drive.personal_not_connected`; nothing is created, nothing goes to the Owner Drive, visibility is not widened).

**Shared Subject behaviour.** Example, Mathematics folder shared by all members:
- Member A uploads a PDF with "Share with Subject" -> Owner Drive, visibility from the purpose/folder rule.
- Member A uploads a revision note with "Only me" -> **A's** Drive, visibility `private`; the folder's shared visibility is **not** inherited.
- Member B uploads a private exercise -> **B's** Drive. A, admins and the Owner cannot list, read or download it (access policy unchanged: private = owner + explicit grants).

## 3. OAuth ownership
- `DriveConnectionRecord` gained `kind: owner|personal` and `ownerUserId`. Store has `getActiveFor(scope)`, `getById`; `saveActive` revokes only the same scope.
- One `createDriveConnectionService({kind})` per kind. `personal`: any approved member, scope always `{personal, ctx.userId}` (member id never from a request).
- OAuth state is signed with `k` (kind) and uses a separate cookie (`__Host-classora-drive-oauth-personal`); a personal state cannot complete an owner connection (tested).
- Token provider is bound to **one connection id**; gateways are cached per connection id; the Owner token is never used for a personal route (router has no such path).
- Refresh tokens stay AES-GCM encrypted server-side (unchanged); status DTO carries no token material (tested).

## 4. Existing placement, reconnect and disconnect
- Reads/verify/trash use `routeStored(file.storage)`: the connection record must match kind and owner or the request fails closed (`drive.route_mismatch`).
- Disconnect revokes credentials only. Files in the member's Drive are untouched; nothing moves to the Owner Drive; file rows keep their placement.
  Downloads/uploads stop (`drive.personal_not_connected` to the owner; other viewers get a generic `files.storage_unavailable`, so connection state does not leak).
- Reconnect: the recorded connection is replaced by the member's new active one **only if** same user and same Google account label; a different account does not regain access (tested).
- Owner Drive disconnect: same router rules (`owner_unavailable`); shared uploads stop, no fallback.
- A visibility change that would cross the storage boundary is refused (`files.storage_mismatch`); there is no implicit move. Nobody can add a version to another member's personal file.
- Backups copy within the Owner Drive only: `personal_drive` files are excluded from backup and from verification inventory (`archive/service.ts`, tested).

## 5. Security checks (unit-tested with fakes)
No fallback in either direction; no client-supplied `storage*`/`driveConnectionId` (strict schema); other members and admins cannot see/download private files;
member never routed to another member's connection; placement/connection mismatch fails closed; pending accounts cannot connect.

## 6. Assumptions needing Member 1 / Owner decision
- **A-1** Only `note_attachment` may be personal today (shared contract has no "study file" purpose).
- **A-2** `submission` and `message_attachment` are audience-bound: Owner Drive bytes, access stays `private` (reference-only). Otherwise teachers/chat members would depend on one member's token.
- **A-3** `library`, `lesson_resource`, `avatar` are Owner-Drive only.
- Personal root folder `root` under the `drive.file` scope is **untested** (spike S3 from Member 4 remains open).
- Subject-level audience: the files module has no Subject concept (folders only). "Share with Subject" currently means the purpose/folder visibility rules, not Subject enrollment.

## 7. Missing production implementation
Supabase adapter for connections/files; mounting `/api/v1/drive/personal/*` and `/api/v1/files/*`; a composition root that builds the router (`gatewayFor` per record with a bound token provider and the record's `rootFolderDriveId`);
Personal Drive connect UI (only the Owner `DrivePanel` exists); real Google calls; account-label change detection beyond string equality; background reconciliation of orphaned personal objects. See `MISSING_IMPLEMENTATIONS.md`.
