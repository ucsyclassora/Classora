# Part A decisions

- **D-A-01 schedule repository is privileged (ops.\*).** `canSeeEvent` is evaluated for users other than the caller (notification audience,
  reminder delivery) and a user-scoped client only sees its own facts under RLS. So the repository, directory and classroom facts run on
  `ops.schedule_*` (service role, `adapters/ops-schedule.ts`); `private.can_see_event` (D-028 windows, no role bypass) is the DB-side twin of
  `visibility.ts` and protects direct client reads through RLS (select-only grants, no client write privilege).
- **D-A-02 `ops.schedule_update_event` takes no actor.** The repository port gives the adapter no actor; the service authorises first and the
  year-freeze trigger + check constraints guard the write. Insert / participants replace DO re-check `events.manage`.
- **D-A-03 reminders are not frozen with the year** so `year.archived` can still cancel them (compare-and-set to `cancelled`).
- **D-A-04 event wiring lives in `src/composition/` and starts from `src/instrumentation.ts`** (Node runtime only, once per instance).
  Handlers resolve their services lazily because Supabase clients are request-scoped.
- **D-A-05 cross-module stubs fail closed** until the merge: assignments (learning) → nobody may read an assignment; calendar/learning
  notification sources → `[]`.
