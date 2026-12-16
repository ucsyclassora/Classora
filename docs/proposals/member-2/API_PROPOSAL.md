# Member 2 — API proposals

## 1. Route handlers are exported, not mounted

`src/app/api/v1/**` is outside the route folders Member 2 owns. The handlers exist and are tested:

```ts
// src/app/api/v1/accounts/route.ts            (Member 1 wires; one line each)
import { createIdentityHandlers, getIdentityRuntime } from '@/modules/identity';
export const GET = createIdentityHandlers(getIdentityRuntime).accounts.list;
```

| Catalog id (verb path as listed in API_CONTRACTS.md)                         | Handler                                                               |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| I-4 `GET /me`                                                                | `identity.me.GET`                                                     |
| I-5 `PATCH /me/profile`                                                      | `identity.me.PATCH`                                                   |
| I-6 `GET /accounts`                                                          | `identity.accounts.list`                                              |
| I-7 `GET /accounts/{userId}`                                                 | `identity.accounts.get`                                               |
| I-8 `POST /accounts/{userId}/status`                                         | `identity.accounts.setStatus`                                         |
| I-9 `PUT /accounts/{userId}/role`                                            | `identity.accounts.changeRole`                                        |
| I-10 `GET/PUT /admins/{userId}/permissions`                                  | `identity.admins.permissions.GET / PUT`                               |
| I-11 `POST /owner/transfer`                                                  | `identity.ownership.transfer`                                         |
| I-12 `GET /directory`                                                        | `identity.directory.GET`                                              |
| C-1 `GET/PATCH /classroom`                                                   | `classroom.classroom.GET / PATCH`                                     |
| C-2 `GET/POST /academic-years`, `PATCH /academic-years/{id}`                 | `classroom.years.list / create / update`                              |
| C-3 `POST /academic-years/{id}/activate`                                     | `classroom.years.activate`                                            |
| C-5 `GET/POST /academic-years/{id}/memberships`, `POST …/{membershipId}/end` | `classroom.years.memberships.list / add`, `classroom.memberships.end` |
| C-6 `GET/POST /academic-years/{id}/subjects`, `PATCH /subjects/{id}`         | `classroom.years.subjects.list / create`, `classroom.subjects.update` |
| C-7 `PUT /subjects/{id}/enrollments`                                         | `classroom.subjects.enrollments.put`                                  |
| C-8 `GET /me/years`                                                          | `classroom.me.years`                                                  |

Only catalog endpoints have HTTP handlers (nothing unlisted was added). `identity.accounts.setStatus`/`changeRole` use the verbs the handlers receive; the catalog's verb for I-9 is `PUT`, for I-8 `POST` — Member 1 picks the exported verb name when mounting.

Public auth flows (I-1 … I-3) are **Server Actions** (the catalog allows them for UI mutations). No public REST handlers for register/login/forgot were created; if a non-browser client is needed, wrap `createIdentityController`/service the same way.

The handlers do not hard-code paths; **Member 1 mounts them at the catalog paths**.

## 2. One endpoint outside the catalog: `GET /auth/callback`

Supabase email links (sign-up confirmation, password recovery) must land on a route that exchanges the PKCE `code` for a session. The Foundation's `supabase/config.toml` already lists `http://localhost:3000/auth/callback` in `additional_redirect_urls`, so the route is anticipated, but it is not in the API catalog. Implemented at `src/app/auth/callback/route.ts` (open-redirect-safe `next`, generic failure redirect). **Needs catalog approval.**
Unverified: the callback URL is sent with a `?next=` query; confirm the Supabase redirect allow-list accepts it (otherwise list `…/auth/callback**`).

## 3. Not implemented (blocked): C-4 archive a year

No `ops.archive_year` exists in migrations 001–008 and years cannot be written directly. See SCHEMA_PROPOSAL S-P1. The UI says archiving is not available yet; no endpoint was invented.

## 4. Field notes

- `GET /accounts` items include `statusReason` and `statusChangedAt` (admin projection, C-P2); no e-mail address (D-026).
- `PUT /subjects/{id}/enrollments` body is `{ userIds: UserId[] }` = the desired active set; response `{ added, removed }`.
- **Proposed additions (UI uses Server Actions for them today, no HTTP endpoint exists):** `GET /subjects/{id}/enrollments` (list active enrollments), `POST /subjects/{id}/enrollments/all` (D-021 bulk enroll, backed by the existing `ops.enroll_all_members`), `GET /academic-years/{id}` (single year).
