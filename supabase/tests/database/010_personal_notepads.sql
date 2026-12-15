-- 010 — personal notepads (migration 0012): owner-only, trigger-managed version. NOT YET EXECUTED (needs `npm run db:reset && npm run db:test`).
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

-- 1 owner, 2 senior admin, 3 member, 4 member, 5 pending
select pg_temp.mkuser(i) from generate_series(1, 5) i;
select ops.bootstrap_owner(pg_temp.u(1));
select ops.set_account_status(pg_temp.u(1), pg_temp.u(i), 'approved') from generate_series(2, 4) i;
select ops.change_role(pg_temp.u(1), pg_temp.u(2), 'senior_admin');

-- Owner of the notepad: member 3.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(3)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok(format($$insert into public.personal_notepads (user_id, content) values (%L, 'first')$$, pg_temp.u(3)), 'a member creates their notepad');
select is((select version from public.personal_notepads), 1, 'first save is version 1');
select lives_ok($$update public.personal_notepads set content = 'second'$$, 'the owner updates');
select is((select version from public.personal_notepads), 2, 'every update bumps the version by exactly one');
select throws_ok($$update public.personal_notepads set version = 99$$, '42501', null, 'the version column cannot be written by clients');
select throws_ok(format($$insert into public.personal_notepads (user_id, content) values (%L, 'dup')$$, pg_temp.u(3)), '23505', null, 'a second first-save collides (stale writer)');
select throws_ok(format($$update public.personal_notepads set content = repeat('x', 20001) where user_id = %L$$, pg_temp.u(3)), '23514', null, 'content is capped at 20 000 characters');
reset role;

-- Nobody else can read or touch it: another member, a Senior Admin and the Owner.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.personal_notepads), 0, 'another member cannot read it');
select throws_ok(format($$insert into public.personal_notepads (user_id, content) values (%L, 'spoof')$$, pg_temp.u(3)), '42501', null, 'another member cannot write one for someone else');
update public.personal_notepads set content = 'overwritten';
reset role;
select is((select content from public.personal_notepads where user_id = pg_temp.u(3)), 'second', 'another member cannot overwrite it');

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.personal_notepads), 0, 'a Senior Admin cannot read it');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.personal_notepads), 0, 'the Owner cannot read it either');
reset role;

-- Pending accounts are not approved: no notepad.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(5)::text, 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(format($$insert into public.personal_notepads (user_id, content) values (%L, 'x')$$, pg_temp.u(5)), '42501', null, 'a pending account cannot create a notepad');
reset role;

select * from finish();
rollback;
