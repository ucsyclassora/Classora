# `drive` module (Member 4)

Google Drive access behind a small `DriveGateway` port, plus the Owner-only OAuth connection flow.

## Implemented (tested with a faked `fetch`; **no live Google call was made**)

- `gateway/google.ts` — resumable session creation (opaque object name, `appProperties` upload marker, `Origin`),
  lookup by marker, ranged streaming, head read for sniffing, trash (never permanent delete), copy (backups),
  error mapping to safe i18n keys (no provider text/ids/tokens in errors), one retry after a 401.
- `oauth/client.ts` + `oauth/connection-service.ts` — authorization-code flow with **PKCE (S256)** and an
  HMAC-signed, HttpOnly, 10-minute state cookie bound to the user; least-privilege scope `drive.file`; broader scopes
  are refused **and revoked**; refresh token is stored only as AES-GCM ciphertext (`crypto.ts`); disconnect revokes remotely.
- `oauth/token-provider.ts` — cached/coalesced access tokens; `invalid_grant` marks the connection `error` and is audited.
- `http/handlers.ts` — F-10 routes (`connect/start`, `connect/callback`, `disconnect`, `status`).
- `ui/DrivePanel.tsx` — Owner panel: disabled / not connected / active / error states.

## Not implemented / unverified

- `drive_connections` table is not in migrations → only an in-memory `DriveConnectionStore`.
- **Spike S3 is unresolved**: under `drive.file` an app may not be able to use a pre-existing Owner-created root folder.
  `connect/callback` therefore _verifies_ the configured folder and fails closed (`error_folder`) instead of guessing.
- Real Google behaviours (CORS on session URIs, 308 handling in `XMLHttpRequest`, md5 availability) need a staging test.
