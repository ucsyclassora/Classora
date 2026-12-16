# Test checklist (Member 4)

## Automated (run) — see `TEST_RESULTS.md` for exact output

- [x] Drive: crypto (AES-GCM tamper/key/KID, HMAC signer, base64url, SHA-256 vector), gateway (headers, host pinning, query escaping, 401 retry, error mapping, no leakage), OAuth (state, PKCE, scopes, revoke, disabled), token provider
- [x] Files domain: names (Burmese), MIME/extension, size, sniffing (incl. truncated UTF-8 regression), state machines, folder cycles/depth
- [x] Files service: init/complete/cancel/resume/expire, quota, rate limit, quarantine, expiry, archive, versions, shares, listing, `FilesPort`
- [x] Access matrix: private/class/shared/admin-only/references/archive, folder inheritance
- [x] Routes: auth, strict bodies, idempotency replay, download headers, ranges (206/416), malformed ids
- [x] Archive: dates, states, verification checks, restore checks, deletion guards, full lifecycle incl. tampering, drift, expiry, Owner-only, re-auth
- [x] UI (jsdom, shared UI **doubled**): states (loading/empty/error/denied/success), upload flow, validation, share panel, deletion typed-confirmation, Burmese
- [x] Uploader protocol: chunking, resume via probe, backoff, fatal vs retryable, abort
- [x] Static hygiene over all three modules

## Manual / not yet possible (needs approved schema, Google test account, browser)

- [ ] Real Google: resumable upload from a browser (CORS), 308/`Range` via XHR, md5 present, `drive.file` + root folder (spike S3), token refresh, revoke
- [ ] Supabase adapters: atomic commit, keyset pagination, RLS + `can_read_file` pgTAP tests mirroring `access.test.ts`
- [ ] Concurrency: two `complete` calls, two `startBackup` calls against real transactions
- [ ] Large files (≥ limit), slow/offline networks, tab close mid-upload (resume), 200+ file folders
- [ ] Backup of a realistic year (time, serverless limits), restore into a scratch DB, permanent-deletion executor
- [ ] Accessibility: screen reader pass (NVDA/VoiceOver/TalkBack), keyboard-only, 200 % zoom, mobile bottom-nav overlap
- [ ] Burmese: native-speaker review, long-name wrapping, Myanmar fonts on iOS/Android
- [ ] Dark/light theme visual pass (the module uses only shared tokens)
- [ ] Full `next build` (blocked by the two pre-existing type errors)
