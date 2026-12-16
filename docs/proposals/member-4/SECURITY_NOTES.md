# Security notes (Member 4)

Each statement names the test that checks it. "Fakes" = in-memory adapters; nothing here was verified against real Google or Supabase.

## Authorization

- One decision function for files/folders (`files/domain/access.ts`); every service path calls it → `domain/access.test.ts`, `service/*.test.ts`.
- **Deny = 404**, identical to "not found" (`information hiding` test). Malformed ids → 404.
- No blanket admin/Owner read of private files (INV-09) → `private files…` tests with `senior_admin` and `owner` contexts.
- Folder shares never reach `private` files; inheritance stops at non-inheriting folders (D-019) → `folder shares and inheritance` tests.
- Archived years: writes → `ARCHIVE_READ_ONLY` (file update/delete/version/share/folder ops); reads need historical membership **and** an approved account → `archive rules` test.
- Grants are re-evaluated on **every** request (revocation, expiry and suspension take effect immediately) → `re-authorizes on every request`.
- Deletion authority = Owner role **and** `archive.approve_deletion` **and** fresh login ≤ 10 min **and** exact typed phrase → `archive/service.test.ts`.

## Uploads / downloads

- The browser never chooses a Drive object: the server finds it by an `appProperties` marker it set itself, requires exactly one, checks size,
  sniffs magic bytes against the declared type, re-checks quota, and only then commits (single transaction in SQL).
- Executables, scripts, HTML/SVG/XML and declared/actual mismatches are **quarantined** and their Drive objects moved to trash → `quarantines…` tests.
- Drive object names are opaque (`cls_<uuid>`); user file names live only in the database. Names are NFC-normalized; control, bidi-override and path characters rejected.
- Download headers: `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`,
  `Referrer-Policy: no-referrer`, forced `attachment` except images, RFC 5987 filename (header-injection tested) → `http/routes.test.ts`.
- The upload URL is a bearer capability: returned only to the uploader, stored **encrypted**, never in idempotency records or logs → `never stores the upload URL…`.
- Deleting a file only soft-deletes in the database and does not touch Drive. Failed, cancelled, expired and quarantined uploads have their Drive objects moved to Drive **trash** (recoverable). No code path permanently deletes from Drive except the Owner-approved `DeletionExecutor` port (no adapter exists).

## Secrets

- Refresh tokens: AES-256-GCM (key via HKDF from `GOOGLE_TOKEN_ENCRYPTION_KEY`, key id in the envelope, AAD = key id). Plaintext exists only transiently in memory inside the OAuth callback, `createTokenProvider` and `disconnect`; it is never stored, returned or logged → `connection.test.ts`.
- OAuth: PKCE S256, HMAC-signed `__Host-` HttpOnly SameSite=Lax state cookie bound to the user and expiring in 10 min; wrong/expired/foreign state rejected; scopes broader than `drive.file` rejected **and revoked**.
- Errors from Drive/OAuth are mapped to fixed keys; provider bodies, Drive ids and tokens never appear in an `AppError` → `google-gateway.test.ts` ("never echo").
- Static guardrail test (`files/testing/hygiene.test.ts`): no `process.env`, `console.*`, browser storage, `innerHTML`/`eval`, emoji, gradients, uncatalogued audit actions, deep cross-module imports.

## Archive / deletion

- Verification and restore evidence is immutable (insert-only) and a missing checksum is a **failure**.
- Transient outages are not recorded as failed evidence (retryable) → `transient outages…`.
- Retention eligibility comes from the clock; labels are advisory → `lagging running label…`.
- The deletion scope is hashed at request and re-hashed at approve **and** execute; drift cancels/blocks → `scope…` tests.
- Nothing in the code can delete without an explicit Owner `executeDeletion`; sweeps only relabel.

## Known risks / not covered

- Real Google behaviour (CORS of session URIs, `308` via XHR, `drive.file` + root-folder access, md5 availability) is **unverified**.
- No malware scanning. A file that matches its declared type is accepted.
- `can_read_file` in SQL / RLS does not exist yet; until then the TypeScript policy is the only enforcement and the service must run with a server client that does not bypass checks silently.
- Reads of the in-memory fakes are synchronous snapshots; real concurrency (two completes racing) relies on the SQL transaction and the compare-and-set that the Supabase adapters must provide.
- Burmese UI strings are unreviewed.
