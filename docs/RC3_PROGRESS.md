# RC3 → v1.0.0 progress (Part A — merge owner)

Work is split across three accounts (see `PROMPT_PART_B_*`, `PROMPT_PART_C_*`). This file tracks Part A and, at merge time, the whole.
"Verified" below means the command was run in the authoring session and passed.

## Part A

| Item                                                                                                                                                                        | State                                   | Evidence                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 4.0.2 `message.new` → notifications hook                                                                                                                                    | DONE                                    | `src/composition/event-wiring.ts`, started by `src/instrumentation.ts` (Node runtime only); `next build` OK |
| 4.0.3 Realtime in ChatScreen                                                                                                                                                | DONE                                    | `ChatScreenLive` (client wrapper) used by `/chat`; polling stays as fallback; `check-client-bundle` OK      |
| 4.1 schedule (migration 0015, pgTAP 013, adapters, composition, 6 routes, reminder job, bus handlers)                                                                       | DONE (DB + code); live Supabase NOT RUN | `tools/local-db-verify.sh`: 001–013 ok (013 = 77 assertions); vitest 795 pass; build + bundle OK            |
| 4.0.1 chat adapter unit tests                                                                                                                                               | OPEN                                    | next                                                                                                        |
| 4.1 `/feed` items of kind `event`                                                                                                                                           | OPEN                                    |                                                                                                             |
| 4.6 hardening (cron GET adapter, notifications tests/keyset/events, Idempotency-Key on POST /announcements, STRICT_BUILD default, rate-limit decision, docs, version 1.0.0) | OPEN                                    |                                                                                                             |
| Final merge of Part B / Part C (+ `…000021_cross_module_fks.sql`, chat FilesPort, schedule AssignmentReadPort, learning notification source, job handlers)                  | WAITING for B and C                     |                                                                                                             |

## Gates at the end of the schedule module

`tsc` 0 · `eslint` 0 errors (2 known warnings in ChatScreen) · `vitest` 81 files / 795 tests · `check:boundaries|wiring|migrations|sql|secrets` OK ·
`STRICT_BUILD=1 next build` OK · `check-client-bundle` OK · pgTAP 001–013 ok.
