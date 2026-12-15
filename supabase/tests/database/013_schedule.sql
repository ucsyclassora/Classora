-- 013 — schedule (migration 0015): event visibility (class / subject / invited, no role bypass), D-028 windows in an archived year,
-- forbidden columns, atomic participant replacement keeping RSVPs, idempotent reminders, compare-and-set transitions,
-- year freeze, server-only writes.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.e(n integer) returns uuid language sql as
$$ select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.r(n integer) returns uuid language sql as
$$ select ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.mkuser(n integer) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'user' || n || '@example.test', '', now(), '{}'::jsonb,
          jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return pg_temp.u(n);
end $$;

-- 1 owner (no membership), 2 senior admin + member (events.manage by default), 3 member, 4 member enrolled in Math,
-- 5 approved but never a member, 6 pending, 7 and 8 members whose membership ends (window tests).
select pg_temp.mkuser(i) from generate_series(1, 8) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 5) i;
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(7, 8) i;
select ops.change_role(pg_temp.u(1), pg_temp.u(2), 'senior_admin');

select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select is((select count(*)::int from public.events), 0, 'no events before the year is active');
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from (values (2), (3), (4), (7), (8)) v(i);

insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
create temp table s as select id from public.subjects where name = 'Math';
-- Since migration 0021 an assignment reminder must point at a real assignment.
insert into public.assignments (id, academic_year_id, subject_id, title, max_score, created_by)
values (pg_temp.r(900), (select id from y), (select id from s), 'Homework', 10, pg_temp.u(1));
grant select on s to public;
insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
select (select id from y), (select id from s), m.id, m.user_id, pg_temp.u(1)
from public.academic_year_memberships m where m.user_id = pg_temp.u(4);

-- Structure --------------------------------------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.events'::regclass), 'events: RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.event_participants'::regclass), 'event_participants: RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.reminders'::regclass), 'reminders: RLS enabled');

-- Server side (service role) writes ---------------------------------------------------------------------------------------
set local role service_role;
select is((ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(1), (select id from y), null, 'Class trip', null,
  '2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', false, 'class')->>'id'), pg_temp.e(1)::text, 'an event manager creates a class event');
select throws_ok(format($$select ops.schedule_insert_event(%L, %L, %L, null, 'Nope', null, '2026-12-21T09:00:00Z', '2026-12-21T10:00:00Z', false, 'class')$$,
  pg_temp.u(3), pg_temp.e(90), (select id from y)), '42501', null, 'a member without events.manage cannot create an event');
select throws_ok(format($$select ops.schedule_insert_event(%L, %L, %L, null, 'Bad', null, '2026-12-21T10:00:00Z', '2026-12-21T09:00:00Z', false, 'class')$$,
  pg_temp.u(2), pg_temp.e(91), (select id from y)), '23514', null, 'an event cannot end before it starts');
select throws_ok(format($$select ops.schedule_insert_event(%L, %L, %L, null, 'Bad', null, '2026-12-21T09:00:00Z', '2026-12-21T09:00:00Z', true, 'class')$$,
  pg_temp.u(2), pg_temp.e(92), (select id from y)), '23514', null, 'an all-day event must span time (end exclusive)');
select throws_ok(format($$select ops.schedule_insert_event(%L, %L, %L, null, 'Bad', null, '2026-12-21T09:00:00Z', '2026-12-21T10:00:00Z', false, 'subject')$$,
  pg_temp.u(2), pg_temp.e(93), (select id from y)), '23514', null, 'a subject event needs a subject');
select ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(2), (select id from y), (select id from s), 'Math quiz', 'bring a pen',
  '2026-12-22T09:00:00Z', '2026-12-22T10:00:00Z', false, 'subject');
select ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(3), (select id from y), null, 'Invite only', null,
  '2026-12-23T09:00:00Z', '2026-12-23T10:00:00Z', false, 'invited');
select ops.schedule_replace_participants(pg_temp.u(2), pg_temp.e(3), array[pg_temp.u(3)]);
select is((ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(4), (select id from y), null, 'Holiday', null,
  '2026-12-25T00:00:00Z', '2026-12-26T00:00:00Z', true, 'class')->>'all_day')::boolean, true, 'an all-day event is stored with an exclusive end');
reset role;

-- Reads (RLS): no role bypass ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select array_agg(title order by title) from public.events), array['Class trip', 'Holiday', 'Invite only'],
  'member 3 sees class events and the event they are invited to, not the Math quiz');
select is((select array_agg(user_id) from public.event_participants), array[pg_temp.u(3)], 'member 3 sees only their own invitation row');
select throws_ok($$insert into public.events (academic_year_id, title, starts_at, ends_at, created_by) values ((select id from y), 'x', now(), now(), auth.uid())$$,
  '42501', null, 'clients cannot insert events');
select throws_ok($$update public.events set title = 'tampered'$$, '42501', null, 'clients cannot update events');
select throws_ok($$delete from public.events$$, '42501', null, 'clients cannot delete events');
select throws_ok($$insert into public.event_participants (event_id, user_id, academic_year_id, added_by) values (gen_random_uuid(), auth.uid(), (select id from y), auth.uid())$$,
  '42501', null, 'clients cannot insert participants (cannot invite themselves)');
select throws_ok($$select dedupe_key from public.reminders$$, '42501', null, 'the reminder dedupe key is not readable');
select throws_ok($$select ops.schedule_get_event(gen_random_uuid())$$, '42501', null, 'clients cannot execute ops.schedule_get_event');
select throws_ok($$select ops.schedule_set_rsvp(gen_random_uuid(), auth.uid(), 'yes')$$, '42501', null, 'clients cannot write an RSVP directly');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select array_agg(title order by title) from public.events), array['Class trip', 'Holiday', 'Math quiz'],
  'member 4 (enrolled in Math, not invited) sees class events and the Math quiz');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select array_agg(title order by title) from public.events), array['Class trip', 'Holiday'],
  'the event manager is a member but sees neither the Math quiz nor the invite-only event they did not invite themselves to (no role bypass)');
select is((select count(*)::int from public.event_participants), 0, 'the manager cannot list participants of an event they cannot see');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.events), 0, 'the owner (not a member) reads no events');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.events), 0, 'an approved non-member reads no events');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(6)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.events) + (select count(*)::int from public.reminders), 0, 'a pending account reads nothing');
reset role;

-- Participants: atomic replace keeps RSVPs ---------------------------------------------------------------------------------
set local role service_role;
select ops.schedule_set_rsvp(pg_temp.e(3), pg_temp.u(3), 'yes');
select is((select jsonb_array_length(ops.schedule_list_participants(pg_temp.e(3)))), 1, 'one invited participant');
select ops.schedule_replace_participants(pg_temp.u(2), pg_temp.e(3), array[pg_temp.u(3), pg_temp.u(4)]);
select is((ops.schedule_list_participants(pg_temp.e(3))->0->>'rsvp'), 'yes', 'a kept participant keeps their RSVP');
select is((select jsonb_array_length(ops.schedule_list_participants(pg_temp.e(3)))), 2, 'the new participant is added without an RSVP');
select ops.schedule_replace_participants(pg_temp.u(2), pg_temp.e(3), array[pg_temp.u(4)]);
select is((select jsonb_agg(p->>'user_id') from jsonb_array_elements(ops.schedule_list_participants(pg_temp.e(3))) p), to_jsonb(array[pg_temp.u(4)::text]),
  'a removed participant is gone');
select ops.schedule_set_rsvp(pg_temp.e(1), pg_temp.u(3), 'maybe');
select ops.schedule_set_rsvp(pg_temp.e(1), pg_temp.u(3), 'no');
select is((select jsonb_array_length(ops.schedule_list_participants(pg_temp.e(1)))), 1, 'RSVP to a class event is one row per user (idempotent)');
select is((ops.schedule_list_participants(pg_temp.e(1))->0->>'rsvp'), 'no', 'the latest RSVP wins');
select throws_ok(format($$select ops.schedule_set_rsvp(%L, %L, 'perhaps')$$, pg_temp.e(1), pg_temp.u(3)), '23514', null, 'RSVP values are constrained');
select throws_ok(format($$select ops.schedule_replace_participants(%L, %L, array[%L]::uuid[])$$, pg_temp.u(3), pg_temp.e(3), pg_temp.u(3)),
  '42501', null, 'only an event manager can replace participants');
reset role;
-- After the invitation list changed, member 3 no longer sees the invite-only event.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.events where id = pg_temp.e(3)), 0, 'removing an invitation removes access to an invited event');
reset role;

-- Reminders: idempotent insert, compare-and-set ---------------------------------------------------------------------------
set local role service_role;
select is((ops.schedule_insert_reminder(pg_temp.r(1), pg_temp.u(3), pg_temp.e(1), null, '2026-12-20T08:00:00Z', 'event:1:2026-12-20T08:00:00Z')->>'created')::boolean,
  true, 'first reminder is created');
select is((ops.schedule_insert_reminder(pg_temp.r(2), pg_temp.u(3), pg_temp.e(1), null, '2026-12-20T08:00:00Z', 'event:1:2026-12-20T08:00:00Z')->>'created')::boolean,
  false, 'the same (user, dedupe key) is not created twice');
select is((ops.schedule_insert_reminder(pg_temp.r(3), pg_temp.u(3), pg_temp.e(1), null, '2026-12-20T08:00:00Z', 'event:1:2026-12-20T08:00:00Z')->'reminder'->>'id'),
  pg_temp.r(1)::text, 'the retry returns the stored reminder');
select throws_ok(format($$select ops.schedule_insert_reminder(%L, %L, null, null, now(), 'none')$$, pg_temp.r(4), pg_temp.u(3)),
  '23514', null, 'a reminder needs exactly one target (none)');
select throws_ok(format($$select ops.schedule_insert_reminder(%L, %L, %L, gen_random_uuid(), now(), 'both')$$, pg_temp.r(5), pg_temp.u(3), pg_temp.e(1)),
  '23514', null, 'a reminder needs exactly one target (both)');
select is((ops.schedule_insert_reminder(pg_temp.r(6), pg_temp.u(3), null, pg_temp.r(900), now(), 'assignment:x')->>'created')::boolean, true,
  'an assignment reminder is accepted for a real assignment');
select is(ops.schedule_transition_reminder(pg_temp.r(1), 'scheduled', 'sent'), true, 'scheduled -> sent');
select is(ops.schedule_transition_reminder(pg_temp.r(1), 'scheduled', 'cancelled'), false, 'compare-and-set: a sent reminder is not cancelled');
select is((ops.schedule_get_reminder(pg_temp.r(1))->>'state'), 'sent', 'state is sent');
select is((select jsonb_array_length(ops.schedule_list_reminders_for_event(pg_temp.e(1)))), 1, 'reminders of an event are listed');
select is((select jsonb_array_length(ops.schedule_list_reminders_for_user(pg_temp.u(3)))), 2, 'reminders of a user are listed');
reset role;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.reminders), 2, 'a user reads their own reminders');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.reminders), 0, 'a user never reads somebody else''s reminders');
reset role;

-- Directory facts (any user) ----------------------------------------------------------------------------------------------
set local role service_role;
select is((ops.schedule_facts(pg_temp.u(4), (select id from y), (select id from s))->>'enrolled')::boolean, true, 'facts: enrolled');
select is((ops.schedule_facts(pg_temp.u(3), (select id from y), (select id from s))->>'enrolled')::boolean, false, 'facts: not enrolled');
select is((ops.schedule_facts(pg_temp.u(5), (select id from y), null)->>'currentMember')::boolean, false, 'facts: not a member');
select is((ops.schedule_facts(pg_temp.u(5), (select id from y), null)->>'approved')::boolean, true, 'facts: approved without membership');
select is((ops.schedule_facts(pg_temp.u(6), null, null)->>'approved')::boolean, false, 'facts: a pending account is not approved');
select is((ops.schedule_active_year()->>'status'), 'active', 'the active year is found');
select is((select jsonb_array_length(ops.schedule_year_member_ids((select id from y)))), 5, 'five approved current members');
select is((select jsonb_array_length(ops.schedule_subject_member_ids((select id from s)))), 1, 'one enrolled member');
select is((ops.schedule_get_subject((select id from s))->>'name'), 'Math', 'subject lookup');
-- Range query: the all-day event ends exclusively at midnight.
select is((select jsonb_array_length(ops.schedule_list_events((select id from y), '2026-12-26T00:00:00Z', '2026-12-27T00:00:00Z'))), 0,
  'a range starting at the exclusive end of an all-day event does not include it');
select is((select jsonb_array_length(ops.schedule_list_events((select id from y), '2026-12-25T00:00:00Z', '2026-12-26T00:00:00Z'))), 1,
  'a range covering the all-day event includes it');
reset role;

-- Update / cancel ------------------------------------------------------------------------------------------------------------
set local role service_role;
select is((ops.schedule_update_event(pg_temp.e(4), null, 'Winter holiday', null, '2026-12-25T00:00:00Z', '2026-12-26T00:00:00Z', true, 'class', null)->>'title'),
  'Winter holiday', 'an event can be renamed');
select ops.schedule_update_event(pg_temp.e(4), null, 'Winter holiday', null, '2026-12-25T00:00:00Z', '2026-12-26T00:00:00Z', true, 'class', '2026-12-01T00:00:00Z');
select is((ops.schedule_update_event(pg_temp.e(4), null, 'Winter holiday', null, '2026-12-25T00:00:00Z', '2026-12-26T00:00:00Z', true, 'class', '2026-12-02T00:00:00Z')->>'cancelled_at')::timestamptz,
  '2026-12-01T00:00:00Z'::timestamptz, 'cancelling twice keeps the first cancellation time (idempotent)');
select throws_ok(format($$select ops.schedule_update_event(%L, null, 'x', null, '2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', false, 'class', null)$$, gen_random_uuid()),
  'P0002', null, 'updating an unknown event fails');
reset role;

-- D-028 windows (archived year) ----------------------------------------------------------------------------------------------
-- Member 7 leaves BEFORE the next events exist; member 8's window ends exactly at the creation of the first of two later events.
select ops.end_membership(pg_temp.u(1), (select id from public.academic_year_memberships where user_id = pg_temp.u(7)), 'left');
select pg_sleep(0.02);
set local role service_role;
select ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(5), (select id from y), null, 'Before leaving', null, '2026-12-27T09:00:00Z', '2026-12-27T10:00:00Z', false, 'class');
reset role;
select pg_sleep(0.02);
select ops.end_membership(pg_temp.u(1), (select id from public.academic_year_memberships where user_id = pg_temp.u(8)), 'left');
update public.academic_year_memberships set ended_at = (select created_at from public.events where id = pg_temp.e(5))
 where user_id = pg_temp.u(8);
select pg_sleep(0.02);
set local role service_role;
select ops.schedule_insert_event(pg_temp.u(2), pg_temp.e(6), (select id from y), null, 'After leaving', null, '2026-12-28T09:00:00Z', '2026-12-28T10:00:00Z', false, 'class');
reset role;
select ok(not private.can_see_event(pg_temp.u(7), pg_temp.e(1)), 'an ended member cannot see events of an ACTIVE year');
select ok(not private.can_see_event(pg_temp.u(8), pg_temp.e(5)), 'an ended member cannot see events of an ACTIVE year (even inside their window)');

update public.academic_years set status = 'archived', archived_at = now(), archived_by = pg_temp.u(1) where label = '2026-27';
select ok(private.can_see_event(pg_temp.u(8), pg_temp.e(5)), 'archived: an event created inside the member''s window stays visible');
select ok(not private.can_see_event(pg_temp.u(8), pg_temp.e(6)), 'archived: an event created after the member left is not visible');
select ok(private.can_see_event(pg_temp.u(7), pg_temp.e(1)), 'archived: a member who left later still sees events created while they were a member');
select ok(not private.can_see_event(pg_temp.u(7), pg_temp.e(5)), 'archived: a member who left earlier cannot see later events');
select ok(private.can_see_event(pg_temp.u(3), pg_temp.e(6)), 'archived: a member who stayed sees every class event');
select ok(private.can_see_event(pg_temp.u(4), pg_temp.e(2)), 'archived: an enrolled member still sees the subject event');
select ok(not private.can_see_event(pg_temp.u(3), pg_temp.e(2)), 'archived: a member who was never enrolled does not');
select ok(not private.can_see_event(pg_temp.u(5), pg_temp.e(1)), 'archived: a non-member never sees anything');
select ok(private.can_see_event(pg_temp.u(4), pg_temp.e(3)), 'archived: an invited participant keeps access to an invited event');
select ok(not private.can_see_event(pg_temp.u(3), pg_temp.e(3)), 'archived: a removed invitee stays out');

-- Year freeze ----------------------------------------------------------------------------------------------------------------
set local role service_role;
select throws_ok(format($$select ops.schedule_insert_event(%L, %L, %L, null, 'Late', null, '2026-12-29T09:00:00Z', '2026-12-29T10:00:00Z', false, 'class')$$,
  pg_temp.u(2), pg_temp.e(94), (select id from y)), '55000', null, 'no event can be created in an archived year');
select throws_ok(format($$select ops.schedule_update_event(%L, null, 'x', null, '2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', false, 'class', null)$$,
  pg_temp.e(1)), '55000', null, 'no event can be changed in an archived year');
select throws_ok(format($$select ops.schedule_set_rsvp(%L, %L, 'yes')$$, pg_temp.e(1), pg_temp.u(3)), '55000', null, 'no RSVP can change in an archived year');
select is(ops.schedule_transition_reminder(pg_temp.r(6), 'scheduled', 'cancelled'), true, 'reminders can still be cancelled after the year is archived');
reset role;

select * from finish();
rollback;
