# Part C contract / foundation requests (nothing below was changed by Part C)

## CR-1 notifications: preferences of OTHER users are invisible to event fan-out

`getNotificationService()` reads `notification_preferences` with the CALLER'S user-scoped client and RLS is owner-only, so other users' opt-outs
are not seen when a staff request fans out `assignment.published` / `grade.released`; in a session-less job request the read runs as `anon` and would throw.
**Proposed:** a service-role function `ops.notification_enabled(p_user uuid, p_category text) returns boolean` used inside `notify`.
(Found by reading the code and migration 0013; not reproduced at runtime.) The due-soon job does not use `notify` and honours opt-outs in SQL.

## CR-2 — RESOLVED

Learning file-reference resolvers were requested; they now exist in the learning module and are registered in `src/composition/event-wiring.ts`.

## CR-3 database export / scratch restore needs storage (Part A / Drive)

See PART_C_PROGRESS "NOT working end to end". Needs: Drive gateway connected, a backup destination (D-009), a scratch project for restore tests.
