# Member 2 — test checklist

Legend: ✅ covered by an executed automated test · ⚠️ code written, **not** executed end-to-end · ⬜ manual/e2e still to do.

**Identity**

- ✅ Registration cannot choose role/status (mass assignment) · ✅ non-enumerating · ✅ rate limit · ✅ whitespace-tolerant e-mail
- ✅ Login landing by status · ✅ disabled signed out · ✅ generic error · ✅ rememberMe forwarded · ✅ throttle
- ✅ Password reset non-enumerating, audit has no e-mail · ✅ logout-all audited
- ✅ Pending: display name only · ✅ status/role keys rejected · ✅ pending/rejected/suspended/disabled blocked from protected calls
- ✅ Account list filters/keyset paging/forged cursor · ✅ NOT_FOUND oracle rule
- ✅ Approve/reject/suspend/reactivate/disable · ✅ self/Owner/rank/illegal transition · ✅ denial audited, DB not called · ✅ event published once
- ✅ Role changes & escalation attempts · ✅ delegated permissions bounds · ✅ ownership transfer (all preconditions)
- ✅ Directory safe fields · ✅ open-redirect guard · ✅ cookie policy function · ✅ error mapping (no provider text)
- ✅ Supabase adapter query shapes against a recording fake · ⚠️ against real Postgres/RLS · ⬜ DB tests

**Classroom**

- ✅ Settings validation (timezone/locale/unknown keys) + audit · ✅ year create/edit/activate rules · ✅ memberships · ✅ subjects (active-year only, duplicates) · ✅ enrollments diff & strangers · ✅ archive-aware visibility · ✅ ClassroomPort facts
- ⚠️ Supabase adapter against real RLS/grants · ⬜ archive (blocked)

**UI**

- ✅ ActionForm renders labelled controls/hints/hidden fields in both locales (server render) · ✅ catalogs complete, Burmese in Myanmar script
- ⬜ Pages (`pages.tsx`) render under Next · ⬜ keyboard/screen-reader pass · ⬜ 360 px / 768 px / desktop visual check · ⬜ native Burmese review · ⬜ Playwright flows (register → approve → login → classroom)
