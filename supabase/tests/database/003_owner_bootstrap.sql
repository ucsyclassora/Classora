begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

create function pg_temp.mkuser(n integer, p_confirmed boolean default true)
returns uuid language plpgsql as $$
declare v uuid := ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'user' || n || '@example.test', '', case when p_confirmed then now() else null end, '{}'::jsonb,
          jsonb_build_object('display_name', 'User ' || n), now(), now(), '', '', '', '');
  return v;
end $$;

select pg_temp.mkuser(1);
select pg_temp.mkuser(2, false);
select pg_temp.mkuser(3);

select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-0000000000ff')$$, 'P0002', null, 'unknown user cannot be bootstrapped');
select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000002')$$, '55000', null, 'unconfirmed email cannot be bootstrapped');
select is((select owner_bootstrapped_at is null from public.system_state), true, 'nothing bootstrapped yet');
-- The invariant trigger is deferred (checked at COMMIT); force it immediate just for this assertion.
set constraints profiles_one_owner_check immediate;
select throws_ok($$update public.profiles set role = 'owner', account_status = 'approved', approved_at = now(), approved_by = id where id = '00000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'an Owner cannot be created without bootstrap (deferred invariant)');
set constraints profiles_one_owner_check deferred;

select lives_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000001')$$, 'bootstrap succeeds for a confirmed user');
select is((select role::text from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'owner', 'user is now Owner');
select is((select account_status::text from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'approved', 'Owner is approved');
select is((select count(*)::int from public.audit_events where action = 'ownership.bootstrapped'), 1, 'bootstrap is audited');
select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000003')$$, '55000', null, 'bootstrap is one-time');
select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000001')$$, '55000', null, 'bootstrap cannot be repeated for the same user');

-- one Owner, ever
select throws_ok($$update public.profiles set role = 'owner', account_status = 'approved', approved_at = now(), approved_by = id where id = '00000000-0000-4000-8000-000000000003'$$,
  '23505', null, 'a second Owner violates the unique index');
select throws_ok($$update public.profiles set account_status = 'suspended' where id = '00000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'the Owner can never become non-approved (even for privileged roles)');
select throws_ok($$delete from public.profiles where id = '00000000-0000-4000-8000-000000000001'$$, '23514', null, 'the Owner profile cannot be deleted');

-- The Owner cannot be targeted by account ops.
select is((ops.set_account_status('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'suspended') ->> 'code'),
  'FORBIDDEN', 'the Owner cannot change their own status (self action denied)');

-- Roles with no EXECUTE on bootstrap.
set local role service_role;
select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000003')$$, '42501', null, 'service_role cannot call bootstrap');
reset role;
set local role authenticated;
select throws_ok($$select ops.bootstrap_owner('00000000-0000-4000-8000-000000000003')$$, '42501', null, 'authenticated cannot call bootstrap');
reset role;

select * from finish();
rollback;
