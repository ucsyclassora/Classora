# Security notes

- Every service method authorizes on the server (`requireApproved`, `requirePermission`, membership/enrollment
  checks); UI hiding (e.g. the moderation button, announcement form) is cosmetic. Each page also re-checks the
  session server-side and the screens' API calls are authorized again by the handlers.
- No role bypass for reading: owners and admins see private chats, other people's reminders and notifications only
  if they are participants/recipients. Moderation (`chat.moderate`) applies to class/subject chat only; a private
  conversation answers NOT_FOUND. Tests cover the owner role for chat, events, reminders and notifications.
- Not-entitled and not-found are indistinguishable (NOT_FOUND). Unknown request keys are rejected (strict Zod).
- Message bodies never enter audit metadata, notifications, logs or job payloads. `message.new` carries ids/type only;
  `event.reminder` carries only the reminder id; grades/assignments carry nothing. Notification payloads pass a
  per-type allow-list and are size-checked in bytes.
- Idempotency: message send (client id + content fingerprint), reminder create (user+target+time), announcement
  (Idempotency-Key, derived announcement id, per-recipient dedupe so a retry never double-notifies), reminder
  delivery (compare-and-set state + per-reminder dedupe).
- Archive: writes in an archived year return ARCHIVE_READ_ONLY; former members see history only up to the moment
  they left (D-028); pending reminders are cancelled on `year.archived`.
- Rate limits: message send 30/min, announcements 60/min (existing rules, in-memory limiter, see D-012).
- Reminder delivery re-checks approval, visibility, cancellation and year state at fire time.
- No secrets, service-role client or `next/headers` in browser code: the screens were bundled for the browser with
  esbuild (platform=browser) without pulling any server module, and the repo boundary and secret scans pass.
- Chat text is the only selectable page content (`data-selectable`), per the shared selection rule.
- Known gaps: no persistence adapters (so nothing is end-to-end tested), in-memory rate limiter is per process,
  Burmese strings need native review, and Realtime authorization (private channels) is untested.
