# Member 2 — database proposals (text only; no SQL was executed, no migration was created)

Member 2 code references **only** objects that exist in migrations 001–008. Everything below is a proposal for Member 1.

## Existing objects referenced by the code

`public.profiles`, `public.admin_permission_grants`, `public.member_directory()`, `public.get_profile_summaries(p_ids)`, `public.classroom`, `public.academic_years`, `public.academic_year_memberships`, `public.subjects`, `public.subject_enrollments`; via `OpsClient`: `ops.set_account_status`, `ops.change_role`, `ops.set_admin_permission`, `ops.transfer_ownership`, `ops.create_year`, `ops.update_year`, `ops.activate_year`, `ops.add_membership`, `ops.end_membership`, `ops.enroll_all_members`, `ops.record_app_audit`.

## Proposed (not existing)

- **S-P1 `ops.archive_year(p_actor, p_year, p_request_id)`** — transactional archive (status→archived, `archived_at`, audit `year.archived`, freeze triggers already exist). Needed for C-4 and for the `year.archived` domain event.
- **S-P2 Transactional audit for direct writes.** Subject create/update and classroom-settings update use the user-scoped client (RLS) and the **app** writes the audit row afterwards (`subject.created`, `subject.updated`, `classroom.settings.updated`). If the audit write fails the data change is already committed. Proposal: `ops.create_subject`, `ops.update_subject`, `ops.update_classroom` (same pattern as the year functions). Same for `enrollment.changed` produced by the per-user enroll/end calls — or one `ops.set_subject_enrollments(p_subject, p_user_ids[])` that does the diff and audit atomically.
- **S-P3 Cross-user membership facts for `ClassroomPort`.** E.g. `ops.is_year_member(p_user, p_year, p_historical)` and `ops.is_enrolled(p_user, p_subject)` (read-only, `SECURITY DEFINER`, service-role only), so other modules get correct answers regardless of RLS.
- **S-P4 Atomic roster read with names** — optional: a `public` function returning memberships joined to display names (today: memberships query + `get_profile_summaries`, two round trips, chunked by 200).

## Observations (no change requested)

- `subject_enrollments` rows are ended with an `UPDATE ended_at`; the RLS policy and grants were taken as documented in migration 0008 and have **not** been exercised against a live database.
