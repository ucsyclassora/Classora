# Part B runbook snippet — Google Drive (B2)

Drive is **disabled by default**: with every `GOOGLE_*` variable empty the gateway fails closed (`SERVICE_UNAVAILABLE`), uploads are refused,
`/drive` shows "not configured", `/files/upload-options` reports `OWNER_DRIVE_UNAVAILABLE`. Setting only some of them fails env validation
(all-or-nothing). Nothing below has been run against real Google (no network/credentials in the build environment).

## 1. Environment (Vercel, all five together)

| Variable                                    | Value                                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth client of type **Web application**                                                             |
| `GOOGLE_REDIRECT_URI`                       | `${NEXT_PUBLIC_APP_URL}/api/v1/drive/connect/callback` (exact string, no trailing slash)             |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID`               | id of the Drive folder that holds all files (Owner flow only)                                        |
| `GOOGLE_TOKEN_ENCRYPTION_KEY`               | >= 32 random chars (e.g. `openssl rand -base64 48`). Encrypts refresh tokens AND upload-session URIs |

## 2. Google Cloud Console

1. Create/select a project; **enable the Google Drive API**.
2. OAuth consent screen: app name, support e-mail; scope **only** `https://www.googleapis.com/auth/drive.file`. Broader scopes are refused _and revoked_ by the app.
3. Credentials -> OAuth client ID -> _Web application_; **Authorised redirect URI** = the `GOOGLE_REDIRECT_URI` above. (No JavaScript origin is needed: the browser PUTs bytes to Google's session URI; the server sets `Origin` when it creates the session.)
4. Publishing status: Google documents that refresh tokens of external apps left in _Testing_ expire after 7 days — **verify this in the console and publish the app (or use an Internal Workspace app) before relying on it**; an expired token flips the connection to `error` and the Owner must reconnect.

## 3. One callback, two flows

`GET /api/v1/drive/connect/callback` is the single redirect URI. `state` starting with `p~` = personal flow, otherwise Owner flow. Each flow
verifies its **own** HMAC-signed, HttpOnly, `__Host-` cookie (10 min, bound to the user id, PKCE S256). The browser is redirected to
`/drive?result=connected|error_<reason>` (Owner) or `/drive?personal=connected|failed` (personal); no provider text is ever put in the URL.

- **Owner / platform Drive** — needs permission `drive.manage_connection` **and** a re-authentication <= 10 min (`POST /api/v1/drive/connect/start`, `/disconnect`; `GET /status`). The callback verifies that the configured root folder is reachable; if not it fails closed with `error_folder`. **Spike S3 is unresolved**: under `drive.file` an app may not see a folder it did not create. If staging shows `error_folder`, the fix is a one-line decision (let the app create its own root folder) — do not widen the scope.
- **Personal Drive** — any approved account (`GET /api/v1/me/drive`, `POST /me/drive/connect/start`, `POST /me/drive/disconnect`). Stores an encrypted refresh token only. **Uploads are not yet routed to a personal Drive** (CR-3), so a connected personal Drive is currently status-only.

## 4. Operations

- Disconnect (either flow) revokes the token at Google (best effort) and **wipes the ciphertext** in the database.
- Rotating `GOOGLE_TOKEN_ENCRYPTION_KEY` makes stored tokens undecryptable: connections flip to `error` on first use (reconnect needed) and open upload sessions fail (users restart the upload). Plan rotation outside school hours.
- Access tokens are cached per server instance (<= 1 h); a disconnect on another instance takes effect there once its cache expires, but the Google-side revoke invalidates the token immediately.
- Tokens, Drive ids and session URIs are never returned to clients or logged; tables `drive_connections`, `personal_drive_connections` have no client policy or grant.

## 5. Smoke test (staging, after connecting the Owner Drive) — NOT run yet

1. `GET /api/v1/files/upload-options?purpose=library` as a librarian -> one enabled option (`class`, `owner_drive`).
2. `POST /api/v1/files/uploads` (`Idempotency-Key`) -> PUT bytes to the returned session -> `POST /api/v1/files/uploads/{uploadId}/complete` (expect `complete`, sniffed MIME).
3. `GET /api/v1/files/{id}/download` as another class member (expect 200 + `Content-Disposition`, no Drive URL in headers/body).
4. `PUT /api/v1/files/{id}/shares`, then read as the grantee; `DELETE /api/v1/files/{id}` and confirm the object is in Drive **trash**.
5. `POST /api/v1/drive/disconnect` -> `GET /api/v1/drive/status` shows `none`; step 2 now fails closed.
