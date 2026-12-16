-- 019 — chat in an ARCHIVED year (D-028), now reachable through ops.archive_year (migration 0020).
-- Historical members keep READ access limited to their window; nobody can send, edit or delete; no role-based read path.
-- Users: 1 owner (never a member); 2 member for the whole year; 3 member, never in Math; 4 left Math early;
-- 5 left the classroom early; 6 pending; 7 approved, never a member.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n integer) returns uuid language sql as
$$ select ('11000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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
create function pg_temp.login(n integer) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.mkuser(i) from generate_series(1, 7) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from unnest(array[2, 3, 4, 5, 7]) i;
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(i)) from generate_series(2, 5) i;
insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
select (select id from y), (select id from public.subjects where name = 'Math'), m.id, m.user_id, pg_temp.u(1)
  from public.academic_year_memberships m where m.user_id in (pg_temp.u(2), pg_temp.u(4));

-- Everyone joined three days ago; user 5 left the year, and user 4 left Math, one day ago.
update public.academic_year_memberships set joined_at = now() - interval '3 days';
update public.academic_year_memberships set ended_at = now() - interval '1 day', ended_by = pg_temp.u(1) where user_id = pg_temp.u(5);
update public.subject_enrollments set created_at = now() - interval '3 days';
update public.subject_enrollments set ended_at = now() - interval '1 day' where user_id = pg_temp.u(4);

create temp table c as select id from public.conversations where type = 'class';
create temp table sc as select id from public.conversations where type = 'subject';
select ops.find_or_create_conversation(gen_random_uuid(), 'private', (select id from y), null, pg_temp.u(2), pg_temp.u(5));
create temp table p as select id from public.conversations where type = 'private';
grant select on c, sc, p to public;
-- One message before and one after the departures, in each conversation.
select ops.insert_message(pg_temp.m(k.n), k.conv, pg_temp.u(2), 'k' || k.n, 'fp' || k.n, k.body, '{}', k.at)
  from (values (1, (select id from c), 'class early', now() - interval '2 days'),
               (2, (select id from c), 'class late', now()),
               (3, (select id from sc), 'math early', now() - interval '2 days'),
               (4, (select id from sc), 'math late', now()),
               (5, (select id from p), 'private early', now() - interval '2 days'),
               (6, (select id from p), 'private late', now())) k(n, conv, body, at)
 order by k.n;

select is((ops.archive_year(pg_temp.u(1), (select id from y))->>'ok')::boolean, true, 'year archived through the ops function');

create function pg_temp.bodies(p_conv uuid) returns text language sql as
$$ select coalesce(string_agg(body, ',' order by seq), '') from public.messages where conversation_id = p_conv $$;
grant execute on function pg_temp.bodies(uuid) to public;
set local role authenticated;

select pg_temp.login(2);
select is(pg_temp.bodies((select id from c)), 'class early,class late', 'a full-year member reads all class history');
select is(pg_temp.bodies((select id from sc)), 'math early,math late', 'and all subject history');
select is(pg_temp.bodies((select id from p)), 'private early,private late', 'and their private chat');
select throws_ok(format($$insert into public.messages (conversation_id, academic_year_id, sender_id, body) values (%L, %L, %L, 'x')$$,
  (select id from c), (select id from y), pg_temp.u(2)), '42501', null, 'clients still cannot write messages directly');

select pg_temp.login(3);
select is(pg_temp.bodies((select id from c)), 'class early,class late', 'classmate reads class history');
select is(pg_temp.bodies((select id from sc)), '', 'never enrolled: no subject history');
select is(pg_temp.bodies((select id from p)), '', 'not a participant: no private history');

select pg_temp.login(4);
select is(pg_temp.bodies((select id from sc)), 'math early', 'left the subject: history stops at departure');
select is(pg_temp.bodies((select id from c)), 'class early,class late', 'but class history is complete');

select pg_temp.login(5);
select is(pg_temp.bodies((select id from c)), 'class early', 'left the classroom: class history stops at departure');
select is(pg_temp.bodies((select id from p)), 'private early', 'private history follows the same window');

select pg_temp.login(1);
select is((select count(*)::int from public.messages), 0, 'the Owner has no read path without membership');
select pg_temp.login(7);
select is((select count(*)::int from public.messages), 0, 'a never-member reads nothing');
select pg_temp.login(6);
select is((select count(*)::int from public.conversations), 0, 'a pending account sees no conversation');

reset role;
set local role service_role;
select throws_ok(format($$select ops.insert_message(gen_random_uuid(), %L, %L, 'late', 'fp', 'too late', '{}', now())$$,
  (select id from c), pg_temp.u(2)), '55000', null, 'no sending into an archived year');
select throws_ok(format($$select ops.edit_message(%L, 'changed', now())$$, pg_temp.m(1)), '55000', null, 'no editing');
select throws_ok(format($$select ops.soft_delete_message(%L, now(), %L)$$, pg_temp.m(1), pg_temp.u(2)), '55000', null, 'no deleting');
select throws_ok(format($$select ops.find_or_create_conversation(gen_random_uuid(), 'private', %L, null, %L, %L)$$,
  (select id from y), pg_temp.u(2), pg_temp.u(3)), '55000', null, 'no new private conversation');
reset role;
select is((select body from public.messages where id = pg_temp.m(1)), 'class early', 'the message is unchanged');

select * from finish();
rollback;
