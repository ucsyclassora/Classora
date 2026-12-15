# Security notes — learning, notes, learning administration

## Authorization model

- **Server-side only.** Every service call starts with `requireApproved` / `requirePermission` (platform `authz` primitives),
  then resource-level rules (year membership, subject enrollment, ownership). UI hiding and page-level permission checks
  are convenience; Server Actions and HTTP handlers only parse and delegate.
- **Existence oracle closed.** Missing, hidden (drafts, other users' notes, other subjects/years) and out-of-scope resources
  all return the identical `NOT_FOUND`. A reader who can see a note/resource but may not change it gets `FORBIDDEN`.
- **No client-controlled identity.** `studentId`, `ownerId`, `gradedBy`, `createdBy`, `isLate`, status transitions, timestamps
  and the max-score snapshot come from the session/server clock/assignment — they do not exist in any request schema.
  Write schemas are `.strict()` (mass-assignment ⇒ 422).
- **Account states.** pending/rejected/suspended/disabled ⇒ the corresponding `ACCOUNT_*` error on every read and write.
- **Archive read-only.** All writes call `assertYearWritable` (⇒ `ARCHIVE_READ_ONLY`); archived reads are limited to former members.
- **Self-grading forbidden** for everyone including the Owner. **Notes have no admin path** (Owner/admins never read private notes).

## Integrity

- Submission versions and grade revisions are append-only (repository interface has no update/delete); tests assert frozen reads.
- Atomic compare-and-append on version number / revision number ⇒ concurrent writers get `CONFLICT` (`stale_*`), never a duplicate number.
- `Idempotency-Key` + request fingerprint: same key+same content ⇒ original receipt; same key+different content ⇒ `IDEMPOTENCY_KEY_REUSED`.
- Deadlines are evaluated from the **server clock**; exactly-at-due is on time.
- Scores compared as exact hundredths; bounds 0…maxScore; ≤ 2 decimals; `maxScore` frozen after the first submission.
- Grade revisions after release do not change what the student sees until released again (separate released pointer).

## Input/output hygiene

- All user text is NFC-normalized and control characters rejected; Unicode Burmese supported (no Zawgyi conversion).
- User content is rendered as **text** (React escaping, `white-space: pre-wrap`); no `dangerouslySetInnerHTML` anywhere.
- External lesson links: `https` only, no credentials, no IP-literal/localhost/internal suffixes, ≤ 2048 chars; rendered with
  `rel="noopener noreferrer nofollow"`, `target="_blank"` and the host shown. The server never fetches them (no SSRF surface).
- File ids are never trusted: `FilesPort.assertAttachable` runs for the **acting user** on every attach (confused-deputy guard).

## Logging, audit, events

- Audit metadata contains ids, enums and counts only — never titles, bodies, feedback, scores or recipient lists. Tests assert this.
- Sensitive writes fail closed if the audit write fails (`INTERNAL`, retry-safe).
- `grade.released` / `assignment.published` events carry ids only.
- Server Actions return plain JSON errors (`code`, message **key**, `details[{path,issue}]`) — no stack traces or values echoed.

## Known residual risks (tracked in OPEN_ITEMS.md)

Audit-after-write (U-09), absent DB-level RLS/immutability (U-10), approximated historical eligibility (U-05),
no rate limiting added at this layer (the platform's rate limiter should wrap the mounted routes — Member 1), no file upload UI (U-04).
