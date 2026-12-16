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

select pg_temp.mkuser(i) from generate_series(1, 4) i;        -- 1 owner, 2 member, 3 member, 4 pending
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(2), 'approved');
select ops.set_account_status(pg_temp.u(1), pg_temp.u(3), 'approved');
select ops.create_year(pg_temp.u(1), '2026-27', '2026-06-01', '2027-03-31');
create temp table y as select id from public.academic_years where label = '2026-27';
grant select on y to public;
select ops.activate_year(pg_temp.u(1), (select id from y));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(2));
select ops.add_membership(pg_temp.u(1), (select id from y), pg_temp.u(3));
insert into public.subjects (academic_year_id, name, created_by) values ((select id from y), 'Math', pg_temp.u(1));
create temp table s as select id from public.subjects where name = 'Math';
grant select on s to public;
create temp table m3 as select id from public.academic_year_memberships where user_id = pg_temp.u(3);
grant select on m3 to public;

-- Enrollment integrity (direct inserts, as the RLS write path would perform them)
select lives_ok(format($$insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
  values (%L, %L, %L, %L, %L)$$, (select id from y), (select id from s), (select id from m3), pg_temp.u(3), pg_temp.u(1)),
  'a current member can be enrolled');
select ops.end_membership(pg_temp.u(1), (select id from m3));
select throws_ok(format($$insert into public.subject_enrollments (academic_year_id, subject_id, membership_id, user_id, created_by)
  values (%L, %L, %L, %L, %L)$$, (select id from y), (select id from s), (select id from m3), pg_temp.u(3), pg_temp.u(1)),
  '23514', null, 'a former member cannot be enrolled via an ended membership');
select throws_ok(format($$update public.subject_enrollments set ended_at = null where user_id = %L$$, pg_temp.u(3)),
  '23514', null, 'an ended enrollment cannot be un-ended');
select is((select count(*)::int from public.subject_enrollments where user_id = pg_temp.u(3) and ended_at is null), 0,
  'ending the membership ended the enrollment');

-- Volatility corrections and idempotent envelopes still work
select is((select provolatile::text from pg_proc where oid = 'private.ops_ok(jsonb)'::regprocedure), 's', 'ops_ok is STABLE');
select is((select provolatile::text from pg_proc where oid = 'private.redact_metadata(jsonb)'::regprocedure), 's', 'redact_metadata is STABLE');
select is((private.ops_fail('FORBIDDEN', 'x') ->> 'ok'), 'false', 'ops_fail envelope');
select is((private.redact_metadata('{"token":"t","n":1}'::jsonb) ->> 'token'), '[redacted]', 'redaction still works');

-- A function created later by the migration role is executable by other roles (pgTAP itself relies on this).
create function pg_temp.late_fn() returns integer language sql as $$ select 1 $$;
set local role authenticated;
select is(pg_temp.late_fn(), 1, 'functions created after the migrations keep the PostgreSQL default PUBLIC EXECUTE');
reset role;

select * from finish();
rollback;
