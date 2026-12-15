# Test checklist

## Automated (unit, fakes only; no network, no Supabase)

Run with `npm test` once dependencies are installed. These files are written for Vitest (`describe/it/expect`).

| Area          | File                                | Covers                                                                                                                                                                                                                                                                           |
| ------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat access   | `communication/service.test.ts`     | private isolation incl. Owner/Admin, non-approved statuses, membership/enrollment, archived read-only, D-028 cut-off, find-or-create under 20 concurrent calls, idempotent send, 30/min limit, edit window, tombstone, moderation audit without content, attachments, read state |
| Chat HTTP     | `communication/http.test.ts`        | 401, 201/200, strict keys, 404 ids, headers                                                                                                                                                                                                                                      |
| Chat rules    | `communication/rules.test.ts`       | window merge (no silent hole), cursors, realtime subscriber lifecycle                                                                                                                                                                                                            |
| Calendar      | `schedule/service.test.ts`          | permissions, visibility without role bypass, RSVP-cannot-grant-access, validation, cancel once + audit, archive, reminder idempotency, delivery once under parallel runs, early-fire refusal, eligibility at delivery                                                            |
| Calendar time | `schedule/time.test.ts`             | Yangon UTC+06:30, Rangoon alias, non-existent times, grid, all-day dates                                                                                                                                                                                                         |
| Notifications | `notifications/service.test.ts`     | dedupe, skip unapproved/disabled, allow-list, keyset paging, other-account isolation, preferences, announcements (permission, idempotency, byte limit, archived)                                                                                                                 |
| Cross-module  | `notifications/integration.test.ts` | private message -> one content-free notification, class chat -> none, event + reminder -> exactly once, grades/assignments carry no payload                                                                                                                                      |
| Catalogs      | `*/catalog.test.ts`                 | English/Burmese keys and placeholders match                                                                                                                                                                                                                                      |

## Manual checklist (needs the real app; none of this could be run here)

- [ ] After Member 1 adds Supabase adapters and route files: each endpoint M-1..M-7, S-1..S-4, T-1..T-4 with two real accounts.
- [ ] RLS: a member cannot read another's private chat or reminders through the Supabase client directly.
- [ ] Realtime: private channel `conv:<id>` rejects a non-participant; reconnect catches up.
- [ ] Reminder job fires once at the right time (Asia/Yangon) after a redeploy mid-wait.
- [ ] Burmese text reviewed by a native speaker; long Burmese messages wrap; IME composition does not send.
- [ ] Keyboard-only and screen reader pass on all three screens; light/dark contrast.
- [ ] Mobile Safari and Android Chrome layouts (bottom nav overlap).
- [ ] Archive a year: chat/calendar read-only, reminders cancelled, history visible to former members up to leave date.
