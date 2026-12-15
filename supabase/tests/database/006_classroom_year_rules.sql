begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.u(n integer) returns uuid language sql as
$$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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

select pg_temp.mkuser(i) from generate_series(1, 5) i;   -- 1 owner, 2 member, 3 member, 4 pending, 5 admin
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(2), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(3), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(5), 'approved');
select ops.change_role(pg_temp.u(1), pg_temp.u(5), 'admin');

select is((ops.create_year(pg_temp.u(2), '2026-27', '2026-06-01', '2027-03-31') ->> 'code'), 'FORBIDDEN', 'a member cannot create a year');
select is((ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31') ->> 'ok'), 'true', 'Owner creates a year');
select is((ops.create_year(pg_temp.u(1), '2026-27b', '2027-01-01', '2027-12-31') ->> 'code'), 'CONFLICT', 'overlapping years rejected');
select is((ops.create_year(pg_temp.u(1), 'bad', '2028-01-01', '2027-01-01') ->> 'code'), 'VALIDATION_FAILED', 'end must be after start');
select is((select status from public.academic_years where label = '2026-27'), 'planned', 'new years are planned');

create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;   -- later assertions run as `authenticated`
select is((ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(4)) ->> 'code'), 'PRECONDITION_FAILED', 'pending accounts cannot become members');
select is((ops.activate_year(pg_temp.u(1), (select id from y)) ->> 'ok'), 'true', 'year activated');
select is((ops.create_year(pg_temp.u(1), '2027-28', '2027-06-01', '2028-03-31') ->> 'ok'), 'true', 'next year planned');
select is((ops.activate_year(pg_temp.u(1), (select id from public.academic_years where label = '2027-28')) ->> 'code'), 'CONFLICT', 'only one active year');
select throws_ok($$update public.academic_years set status = 'planned' where label = '2026-27'$$, '23514', null, 'active -> planned is illegal');

select is((ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(2)) ->> 'ok'), 'true', 'member added');
select is((ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(2)) ->> 'code'), 'CONFLICT', 'cannot be a double-active member');
select is((ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(3)) ->> 'ok'), 'true', 'second member added');

-- RLS: subjects
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(format($$insert into public.subjects (academic_year_id, name, created_by) values (%L, 'Math', %L)$$, (select id from y), pg_temp.u(2)),
  '42501', null, 'a member cannot create subjects');
reset role;

select is((ops.set_admin_permission(pg_temp.u(1), pg_temp.u(5), 'subjects.manage', true) ->> 'ok'), 'true', 'grant subjects.manage');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok(format($$insert into public.subjects (academic_year_id, name, created_by) values (%L, 'Math', %L)$$, (select id from y), pg_temp.u(5)),
  'an Admin with subjects.manage creates a subject in the active year');
select throws_ok(format($$insert into public.subjects (academic_year_id, name, created_by) values (%L, 'Hack', %L)$$, (select id from y), pg_temp.u(2)),
  '42501', null, 'created_by must be the caller');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.subjects), 1, 'a current member can read year subjects');
reset role;

-- Enrollments: bulk action + consistency
create temp table s as select id from public.subjects where name = 'Math';
grant select on s to public;
select is((ops.enroll_all_members(pg_temp.u(2), (select id from s)) ->> 'code'), 'FORBIDDEN', 'a member cannot bulk enroll');
select is((ops.enroll_all_members(pg_temp.u(1), (select id from s)) -> 'data' ->> 'enrolled'), '2', 'bulk enroll enrolls both members');
select is((ops.enroll_all_members(pg_temp.u(1), (select id from s)) -> 'data' ->> 'enrolled'), '0', 'bulk enroll is idempotent');
select is((select count(*)::int from public.subject_enrollments where ended_at is null), 2, 'two active enrollments');
select ok(private.is_enrolled(pg_temp.u(2), (select id from s)), 'is_enrolled helper');

-- Ending a membership ends enrollments
select is((ops.end_membership(pg_temp.u(1), (select id from public.academic_year_memberships where user_id = pg_temp.u(2))) ->> 'ok'), 'true', 'membership ended');
select is((select count(*)::int from public.subject_enrollments where user_id = pg_temp.u(2) and ended_at is null), 0, 'enrollment ended with the membership');
select ok(private.was_year_member(pg_temp.u(2), (select id from y)), 'historical membership remains');
select ok(not private.is_year_member(pg_temp.u(2), (select id from y)), 'no longer a current member');
select ok(not private.can_view_year_content(pg_temp.u(2), (select id from y)), 'a former member loses current-year content access (D-028)');

-- Archived-year freeze applies to EVERY role (simulated transition; ops.archive_year arrives in 0013)
update public.academic_years set status = 'archived', archived_at = now(), archived_by = pg_temp.u(1) where label = '2026-27';
select throws_ok(format($$insert into public.subjects (academic_year_id, name, created_by) values (%L, 'Late', %L)$$, (select id from y), pg_temp.u(1)),
  '55000', null, 'writes to an archived year are rejected even for privileged roles');
select throws_ok($$update public.academic_years set label = 'renamed' where label = '2026-27'$$, '55000', null, 'archived years are frozen');
select throws_ok($$update public.subjects set name = 'x'$$, '55000', null, 'archived subjects cannot change');
select is((ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(5)) ->> 'code'), 'ARCHIVE_READ_ONLY', 'ops report ARCHIVE_READ_ONLY');
select ok(private.can_view_year_content(pg_temp.u(2), (select id from y)), 'historical member can view archived content');

select * from finish();
rollback;
